import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IChartApi, ISeriesApi, LineStyle } from 'lightweight-charts';
import { Lock, Unlock, GripVertical, X, Check, ShieldCheck } from 'lucide-react';
import { OpenLimitOrder } from '@/hooks/useOpenOrders';
import { FastPositionResponse } from '@/services/manualTradeService';
import { subscribeLiveTradeTicks } from '@/hooks/useLevel2MarketData';
import { getLatestLiveTick } from '@/services/liveMarketHub';
import { resolveCachedFeeRatesForSymbol } from '@/hooks/useTradingFeeProfile';
import {
  formatCompactPnl,
  resolveEffectiveEntryContext,
  resolveOrderEntryContext,
} from '@/utils/positionPnl';
import {
  CandleLike,
  ChartTpSlPreferences,
  computeMirroredTpFromSl,
  computeNetAdjustedPnl,
  formatLiveDistancePct,
  isSlBeyondLiquidation,
  resolveSmartBracketSnap,
} from '@/utils/chartBracketSnap';
import { OrderbookWall } from '@/utils/liquidityWallMagnet';
import {
  DraftBracketState,
  emitDraftBracketPatchFromChart,
  getDraftBracketState,
  normalizeDraftSymbol,
  subscribeDraftBracketState,
} from '@/utils/draftBracketBus';
import { ChartBracketControlBar } from './ChartBracketControlBar';
import type { OccupiedTradePillBox } from '@/utils/chartPillCollision';

export interface DragPnlPreview {
  orderId: string;
  price: number;
  isSL: boolean;
  isTP: boolean;
  side: 'buy' | 'sell';
  amount: number;
  entryPrice?: number;
  snapLabel?: string;
}

interface PendingModSnapshot {
  orderId: string;
  newPrice: number;
  isSL: boolean;
  side: 'buy' | 'sell';
  amount: number;
  targetOrder: OpenLimitOrder;
}

interface OptimisticModOverride {
  orderId: string;
  oldOrderId?: string;
  newPrice: number;
  isInFlight?: boolean;
}

interface TradePositionOverlayProps {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  symbol: string;
  exchange: string;
  currentPrice: number;
  activePosition?: FastPositionResponse | null;
  openOrders: OpenLimitOrder[];
  candlesReadyTick: number;
  isDark: boolean;
  pendingModification: PendingModSnapshot | null;
  optimisticModification?: OptimisticModOverride | null;
  dragPreviewRef: React.MutableRefObject<DragPnlPreview | null>;
  registerDragSyncRef: React.MutableRefObject<(() => void) | null>;
  formatPrice?: (price: number | undefined | null) => string;
  prefs: ChartTpSlPreferences;
  onUpdatePrefs: (patch: Partial<ChartTpSlPreferences>) => void;
  unlockedOrderId: string | null;
  onUnlockedOrderChange: (orderId: string | null) => void;
  onStartPillDrag?: (
    order: OpenLimitOrder,
    clientX: number,
    clientY: number,
    isTouch: boolean
  ) => void;
  onInlinePriceEdit?: (order: OpenLimitOrder, newPrice: number) => void;
  onCancelOrder?: (order: OpenLimitOrder) => void;
  onMoveSlToBreakeven?: () => void;
  isMovingBreakeven?: boolean;
  cancellingOrderId?: string | null;
  onStartEntryBracketDrag?: (
    type: 'tp' | 'sl',
    e: React.PointerEvent<HTMLElement>
  ) => void;
  entryBracketDragPreviewRef?: React.MutableRefObject<{
    type: 'tp' | 'sl';
    price: number;
  } | null>;
  wallsRef?: React.MutableRefObject<OrderbookWall[]>;
  candlesRef?: React.MutableRefObject<CandleLike[]>;
  makerFeeRate?: number;
  takerFeeRate?: number;
  tradePillBoxesRef?: React.MutableRefObject<OccupiedTradePillBox[]>;
  onTradePillBoxesChange?: () => void;
  forceCompactMobile?: boolean;
  mobileControlTopOffset?: number;
  mobileControlLeftOffset?: number;
  onMobileControlBarVisibleChange?: (visible: boolean) => void;
}

type DraftDragKind = 'entry' | 'tp' | 'sl' | `tp_ladder:${string}`;

function formatShortPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '0';
  if (price >= 1000) return price.toFixed(2);
  if (price >= 1) return price.toFixed(4);
  if (price >= 0.0001) return price.toFixed(6);
  return price.toFixed(7);
}

/**
 * Pro-trader Binance-style chart overlay rendering:
 * 1. Entry Price horizontal line + live unrealized P/L pill + direct +TP / +SL / BE handles
 * 2. Interactive TP, SL, and Limit order pills with Binance Click-to-Unlock -> Drag/Inline Edit -> Click-to-Lock
 * 3. Net/Gross fee-adjusted P/L, live % distance, R:R, Liquidation Danger guard, Anti-Wick & Breakeven badges
 * 4. 60fps Shaded Risk/Reward Zones (Entry <-> TP emerald, Entry <-> SL rose)
 * 5. Pre-Trade Live Draggable Draft Preview Lines (Entry, TP/Multi-TP Ladder, SL) synced 2-way with ManualTradeModal
 */
export const TradePositionOverlay: React.FC<TradePositionOverlayProps> = React.memo(({
  chart,
  series,
  symbol,
  exchange,
  currentPrice,
  activePosition,
  openOrders,
  candlesReadyTick,
  isDark,
  pendingModification,
  optimisticModification,
  dragPreviewRef,
  registerDragSyncRef,
  formatPrice,
  prefs,
  onUpdatePrefs,
  unlockedOrderId,
  onUnlockedOrderChange,
  onStartPillDrag,
  onInlinePriceEdit,
  onCancelOrder,
  onMoveSlToBreakeven,
  isMovingBreakeven = false,
  cancellingOrderId = null,
  onStartEntryBracketDrag,
  entryBracketDragPreviewRef,
  wallsRef,
  candlesRef,
  makerFeeRate,
  takerFeeRate,
  tradePillBoxesRef,
  onTradePillBoxesChange,
  forceCompactMobile = false,
  mobileControlTopOffset = 8,
  mobileControlLeftOffset = 8,
  onMobileControlBarVisibleChange,
}) => {
  const prevTradeBoxesSigRef = useRef<string>('');
  const onTradePillBoxesChangeRef = useRef<(() => void) | undefined>(onTradePillBoxesChange);
  onTradePillBoxesChangeRef.current = onTradePillBoxesChange;
  const entryLineRef = useRef<any>(null);
  const entryLineSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const draftLinesRef = useRef<Map<string, any>>(new Map());
  const draftLinesSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

  const containerElRef = useRef<HTMLDivElement | null>(null);
  const tpZoneElRef = useRef<HTMLDivElement | null>(null);
  const slZoneElRef = useRef<HTMLDivElement | null>(null);
  const tpMeasureElRef = useRef<HTMLDivElement | null>(null);
  const tpMeasureLabelRef = useRef<HTMLSpanElement | null>(null);
  const slMeasureElRef = useRef<HTMLDivElement | null>(null);
  const slMeasureLabelRef = useRef<HTMLSpanElement | null>(null);
  const livePriceRef = useRef<number>(
    getLatestLiveTick(symbol, exchange)?.price || currentPrice
  );
  const lastDirectTickAtRef = useRef<number>(0);
  const badgeElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const badgeTextElementsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const badgeDistElementsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const badgeWarnElementsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const badgeSnapElementsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const entryBadgeElRef = useRef<HTMLDivElement | null>(null);
  const entryBadgeTextRef = useRef<HTMLSpanElement | null>(null);
  const draftBadgeElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const rafRef = useRef<number | null>(null);

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingPriceInput, setEditingPriceInput] = useState<string>('');
  const [entryInProfit, setEntryInProfit] = useState<boolean>(false);
  const entryInProfitRef = useRef<boolean>(false);
  const justDraggedUntilRef = useRef<number>(0);
  const [isCompactMobile, setIsCompactMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const forceCompactMobileRef = useRef<boolean>(forceCompactMobile);
  forceCompactMobileRef.current = forceCompactMobile;
  const effectiveCompactMobile = Boolean(forceCompactMobile || isCompactMobile);
  const isCompactMobileRef = useRef<boolean>(effectiveCompactMobile);
  isCompactMobileRef.current = effectiveCompactMobile;
  const [entryActionsOpenMobile, setEntryActionsOpenMobile] = useState<boolean>(false);
  const [draftState, setDraftState] = useState<DraftBracketState | null>(() => {
    const initial = getDraftBracketState();
    return initial && normalizeDraftSymbol(initial.symbol) === normalizeDraftSymbol(symbol)
      ? initial
      : null;
  });
  const [activeDraftDrag, setActiveDraftDrag] = useState<{
    kind: DraftDragKind;
    price: number;
    snapLabel?: string;
  } | null>(null);
  const activeDraftDragRef = useRef<{
    kind: DraftDragKind;
    price: number;
    snapLabel?: string;
  } | null>(null);
  activeDraftDragRef.current = activeDraftDrag;

  // Subscribe to pre-trade draft bracket preview bus scoped to this chart's symbol
  useEffect(() => {
    const targetNorm = normalizeDraftSymbol(symbol);
    const syncDraft = (next: DraftBracketState | null) => {
      if (next && next.active && normalizeDraftSymbol(next.symbol) === targetNorm) {
        setDraftState(next);
      } else {
        setDraftState(null);
      }
    };
    syncDraft(getDraftBracketState());
    return subscribeDraftBracketState(syncDraft);
  }, [symbol]);

  useEffect(() => {
    lastDirectTickAtRef.current = 0;
    const latestTickPx = getLatestLiveTick(symbol, exchange)?.price || 0;
    livePriceRef.current = latestTickPx > 0 ? latestTickPx : (currentPrice > 0 ? currentPrice : 0);
  }, [symbol, exchange]);

  useEffect(() => {
    // Only apply React prop `currentPrice` when no fresher direct WS tick has arrived recently
    // (prevents throttled mobile thermal-guard props from overwriting real-time live ticks)
    if (currentPrice > 0) {
      const hasFreshDirectTick =
        livePriceRef.current > 0 && Date.now() - lastDirectTickAtRef.current < 2500;
      if (!hasFreshDirectTick) {
        livePriceRef.current = currentPrice;
      }
    }
  }, [currentPrice]);

  // Clear inline editor if unlocked order changes or order disappears
  useEffect(() => {
    if (editingOrderId && unlockedOrderId !== editingOrderId && prefs.interactionMode === 'click_unlock') {
      setEditingOrderId(null);
    }
  }, [unlockedOrderId, editingOrderId, prefs.interactionMode]);

  // Esc key closes inline edit and locks any unlocked pill
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingOrderId) {
          setEditingOrderId(null);
        }
        if (unlockedOrderId) {
          onUnlockedOrderChange(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingOrderId, unlockedOrderId, onUnlockedOrderChange]);

  const entryContext = useMemo(
    () => resolveEffectiveEntryContext(activePosition, openOrders, symbol),
    [activePosition, openOrders, symbol]
  );

  const isFuturesSymbol = Boolean(
    symbol.includes(':') || entryContext?.source === 'futures_position'
  );
  const isInverseSymbol = Boolean(activePosition?.is_inverse || entryContext?.isInverse);

  const symbolFeeFallback = useMemo(
    () => resolveCachedFeeRatesForSymbol(symbol, exchange, isFuturesSymbol, isInverseSymbol),
    [symbol, exchange, isFuturesSymbol, isInverseSymbol, draftState]
  );

  const effectiveMakerFee = draftState?.makerFeeRate ?? makerFeeRate ?? symbolFeeFallback.makerRate;
  const effectiveTakerFee = draftState?.takerFeeRate ?? takerFeeRate ?? symbolFeeFallback.takerRate;

  const hasActiveSl = useMemo(
    () => (openOrders || []).some((o) => Boolean(o.isSoftwareSL) && o.price > 0),
    [openOrders]
  );

  // Manage the horizontal Entry Price line on the active candlestick series.
  useEffect(() => {
    if (!series) return;

    const removeEntryLine = () => {
      if (entryLineRef.current && entryLineSeriesRef.current) {
        try {
          entryLineSeriesRef.current.removePriceLine(entryLineRef.current);
        } catch {
          // series may already be disposed
        }
      }
      entryLineRef.current = null;
      entryLineSeriesRef.current = null;
    };

    if (!entryContext || entryContext.entryPrice <= 0) {
      removeEntryLine();
      return;
    }

    if (entryLineSeriesRef.current !== series) {
      removeEntryLine();
    }

    if (!entryLineRef.current) {
      entryLineRef.current = series.createPriceLine({
        price: entryContext.entryPrice,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: '',
        axisLabelColor: '#0284c7',
        axisLabelTextColor: '#ffffff',
      });
      entryLineSeriesRef.current = series;
    } else {
      entryLineRef.current.applyOptions({
        price: entryContext.entryPrice,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: '',
        axisLabelColor: '#0284c7',
        axisLabelTextColor: '#ffffff',
      });
    }
  }, [series, entryContext, candlesReadyTick]);

  useEffect(() => {
    return () => {
      if (entryLineRef.current && entryLineSeriesRef.current) {
        try {
          entryLineSeriesRef.current.removePriceLine(entryLineRef.current);
        } catch {
          // ignore
        }
      }
      entryLineRef.current = null;
      entryLineSeriesRef.current = null;
    };
  }, [series]);

  // Manage Pre-Trade Draft Preview Price Lines on the candlestick series
  useEffect(() => {
    const clearAllDraftLines = () => {
      const targetSeries = draftLinesSeriesRef.current;
      if (targetSeries) {
        draftLinesRef.current.forEach((line) => {
          try {
            targetSeries.removePriceLine(line);
          } catch {
            // ignore
          }
        });
      }
      draftLinesRef.current.clear();
      draftLinesSeriesRef.current = null;
    };

    if (
      !series ||
      !prefs.showDraftPreview ||
      !draftState ||
      !draftState.active ||
      (!draftState.tpEnabled && !draftState.slEnabled)
    ) {
      clearAllDraftLines();
      return;
    }

    if (draftLinesSeriesRef.current && draftLinesSeriesRef.current !== series) {
      clearAllDraftLines();
    }
    draftLinesSeriesRef.current = series;

    const desiredLines: Array<{
      key: string;
      price: number;
      color: string;
      lineStyle: LineStyle;
      lineWidth: 1 | 2;
      axisLabelColor: string;
    }> = [];

    const effEntry =
      activeDraftDrag?.kind === 'entry' ? activeDraftDrag.price : draftState.entryPrice;
    if (effEntry > 0 && draftState.orderType !== 'Market') {
      desiredLines.push({
        key: 'draft-entry',
        price: effEntry,
        color: 'rgba(56, 189, 248, 0.8)',
        lineStyle: LineStyle.Dashed,
        lineWidth: activeDraftDrag?.kind === 'entry' ? 2 : 1,
        axisLabelColor: '#0369a1',
      });
    }

    if (draftState.tpEnabled && draftState.multiTpEnabled && draftState.tpLadder && draftState.tpLadder.length > 0) {
      draftState.tpLadder.forEach((item) => {
        const dragKey: DraftDragKind = `tp_ladder:${item.id}`;
        const px = activeDraftDrag?.kind === dragKey ? activeDraftDrag.price : item.price;
        if (px > 0) {
          desiredLines.push({
            key: `draft-${dragKey}`,
            price: px,
            color: 'rgba(34, 197, 94, 0.82)',
            lineStyle: LineStyle.Dashed,
            lineWidth: activeDraftDrag?.kind === dragKey ? 2 : 1,
            axisLabelColor: '#15803d',
          });
        }
      });
    } else if (draftState.tpEnabled) {
      const tpPx =
        activeDraftDrag?.kind === 'tp' ? activeDraftDrag.price : Number(draftState.tpPrice || 0);
      if (tpPx > 0) {
        desiredLines.push({
          key: 'draft-tp',
          price: tpPx,
          color: 'rgba(34, 197, 94, 0.85)',
          lineStyle: LineStyle.Dashed,
          lineWidth: activeDraftDrag?.kind === 'tp' ? 2 : 1,
          axisLabelColor: '#15803d',
        });
      }
    }

    if (draftState.slEnabled) {
      const slPx =
        activeDraftDrag?.kind === 'sl' ? activeDraftDrag.price : Number(draftState.slPrice || 0);
      if (slPx > 0) {
        desiredLines.push({
          key: 'draft-sl',
          price: slPx,
          color: 'rgba(244, 63, 94, 0.85)',
          lineStyle: LineStyle.Dotted,
          lineWidth: activeDraftDrag?.kind === 'sl' ? 2 : 1,
          axisLabelColor: '#be123c',
        });
      }
    }

    const desiredKeys = new Set(desiredLines.map((l) => l.key));
    for (const [k, line] of draftLinesRef.current.entries()) {
      if (!desiredKeys.has(k)) {
        try {
          series.removePriceLine(line);
        } catch {
          // ignore
        }
        draftLinesRef.current.delete(k);
      }
    }

    for (const spec of desiredLines) {
      const existing = draftLinesRef.current.get(spec.key);
      if (!existing) {
        const created = series.createPriceLine({
          price: spec.price,
          color: spec.color,
          lineWidth: spec.lineWidth,
          lineStyle: spec.lineStyle,
          axisLabelVisible: true,
          title: '',
          axisLabelColor: spec.axisLabelColor,
          axisLabelTextColor: '#ffffff',
        });
        if (created) draftLinesRef.current.set(spec.key, created);
      } else {
        existing.applyOptions({
          price: spec.price,
          color: spec.color,
          lineWidth: spec.lineWidth,
          lineStyle: spec.lineStyle,
          axisLabelColor: spec.axisLabelColor,
        });
      }
    }
  }, [series, draftState, activeDraftDrag, candlesReadyTick, prefs.showDraftPreview]);

  useEffect(() => {
    return () => {
      const targetSeries = draftLinesSeriesRef.current;
      if (targetSeries) {
        draftLinesRef.current.forEach((line) => {
          try {
            targetSeries.removePriceLine(line);
          } catch {
            // ignore
          }
        });
      }
      draftLinesRef.current.clear();
      draftLinesSeriesRef.current = null;
    };
  }, [series]);

  const formatMicroUsd = (val: number): string => {
    const sign = val >= 0 ? '+' : '-';
    const abs = Math.abs(val);
    if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}K`;
    if (abs >= 10) return `${sign}$${abs.toFixed(1)}`;
    if (abs >= 0.01) return `${sign}$${abs.toFixed(2)}`;
    return `${sign}$${abs.toFixed(3)}`;
  };

  const formatBracketLabel = (
    order: OpenLimitOrder,
    pnlUsd: number | null,
    pnlPct: number | null,
    rrText: string = '',
    priceOverride?: number
  ): string => {
    const isSL = Boolean(order.isSoftwareSL);
    const isTP = order.mode === 'TP';
    const rawQty = Number(order.remaining > 0 ? order.remaining : order.amount) || 0;
    const qtyStr = rawQty > 0 ? ` ${rawQty >= 1 ? rawQty.toFixed(2) : rawQty.toFixed(4)}` : '';
    const netTag = prefs.netPnlMode ? 'Net ' : '';

    // Ultra-compact Binance Mobile pill labels so candles stay 100% unobstructed on phones!
    // PC & Tablet (>= 560px) keep the full detailed desktop format untouched.
    if (effectiveCompactMobile) {
      if (isSL) {
        const tag = order.breakevenActivated ? 'BE' : 'SL';
        const dwell =
          order.antiWickState === 'dwelling' && (order.antiWickRemainingSec || 0) > 0
            ? ` ${Number(order.antiWickRemainingSec).toFixed(0)}s`
            : '';
        if (pnlUsd !== null) return `${tag}${dwell} ${formatMicroUsd(pnlUsd)}`;
        return `${tag}${dwell} ${formatShortPrice(priceOverride ?? order.price)}`;
      }
      if (isTP) {
        if (pnlUsd !== null) return `TP ${formatMicroUsd(pnlUsd)}`;
        return `TP ${formatShortPrice(priceOverride ?? order.price)}`;
      }
      const sideIcon = order.side === 'buy' ? '▲' : '▼';
      const pxVal = priceOverride ?? order.price;
      return `${sideIcon} ${formatPrice ? formatPrice(pxVal) : formatShortPrice(pxVal)}`;
    }

    if (isSL) {
      const modeUpper = String(order.mode || '').toUpperCase();
      const typeUpper = String(order.type || '').toUpperCase();
      const modeTag =
        modeUpper === 'TRAILING_CHASE' || typeUpper === 'TRAILING_CHASE'
          ? 'TRAIL CHASE'
          : modeUpper === 'SMART_CHASE'
            ? 'CHASE'
            : modeUpper === 'TRAILING'
              ? 'TRAIL'
              : 'SL';
      const icon = order.breakevenActivated ? '🛡️ BE' : (pnlUsd !== null && pnlUsd >= 0 ? '🛡️' : '🛑');
      const prefix = modeTag === 'SL' ? icon : `${icon} ${modeTag}`;
      const dwellBadge =
        order.antiWickState === 'dwelling' && (order.antiWickRemainingSec || 0) > 0
          ? ` ⏱${Number(order.antiWickRemainingSec).toFixed(1)}s`
          : '';
      if (pnlUsd !== null && pnlPct !== null) {
        return `${prefix}${qtyStr}${dwellBadge} · ${netTag}${formatCompactPnl(pnlUsd, pnlPct)}`;
      }
      return `${prefix}${qtyStr}${dwellBadge} @ ${formatShortPrice(priceOverride ?? order.price)}`;
    }

    if (isTP) {
      if (pnlUsd !== null && pnlPct !== null) {
        return `🎯 TP${qtyStr} · ${netTag}${formatCompactPnl(pnlUsd, pnlPct)}${rrText}`;
      }
      return `🎯 TP${qtyStr} @ ${formatShortPrice(priceOverride ?? order.price)}`;
    }

    // Pending regular Limit / Iceberg Order
    const sideIcon = order.side === 'buy' ? '▲ BUY' : '▼ SELL';
    const iceTag = order.isIceberg ? ' 🧊' : '';
    const pxVal = priceOverride ?? order.price;
    const showInlinePx = !(prefs.interactionMode === 'direct_drag' || unlockedOrderId === order.id);
    return showInlinePx
      ? `${sideIcon}${iceTag}${qtyStr} @${formatPrice ? formatPrice(pxVal) : formatShortPrice(pxVal)}`
      : `${sideIcon}${iceTag}${qtyStr}`;
  };

  // Build specs for ALL open orders (SL, TP, and pending Limit orders)
  const orderSpecs = useMemo(() => {
    const validOrders = (openOrders || []).filter((o) => o && o.price > 0);
    if (validOrders.length === 0) return [];

    const resolveModOverride = (orderId: string): { newPrice: number; showPendingRing: boolean } | null => {
      if (pendingModification?.orderId === orderId) {
        return { newPrice: pendingModification.newPrice, showPendingRing: true };
      }
      if (
        optimisticModification &&
        (optimisticModification.orderId === orderId || optimisticModification.oldOrderId === orderId)
      ) {
        return {
          newPrice: optimisticModification.newPrice,
          showPendingRing: Boolean(optimisticModification.isInFlight),
        };
      }
      return null;
    };

    const firstSl = validOrders.find((o) => Boolean(o.isSoftwareSL));
    const slRiskAbs = (() => {
      if (!firstSl || !entryContext) return 0;
      const slOverride = resolveModOverride(firstSl.id);
      const slPx = slOverride ? slOverride.newPrice : firstSl.price;
      const slCtx = resolveOrderEntryContext(firstSl, entryContext);
      if (!slCtx) return 0;
      const slPnl = computeNetAdjustedPnl({
        entryPrice: slCtx.entryPrice,
        targetPrice: slPx,
        amount: slCtx.amount,
        side: slCtx.side,
        isInverse: slCtx.isInverse,
        contracts: slCtx.contracts,
        contractSize: slCtx.contractSize,
        entryFeeRate: effectiveMakerFee,
        exitFeeRate: effectiveTakerFee,
        useNet: prefs.netPnlMode,
      });
      return slPnl && slPnl.pnlUsd < 0 ? Math.abs(slPnl.pnlUsd) : 0;
    })();

    return validOrders.map((order) => {
      const modOverride = resolveModOverride(order.id);
      const isPending = Boolean(modOverride?.showPendingRing);
      const effectivePx = modOverride ? modOverride.newPrice : order.price;
      const isSL = Boolean(order.isSoftwareSL);
      const isTP = order.mode === 'TP';
      const kind: 'sl' | 'tp' | 'limit' = isSL ? 'sl' : isTP ? 'tp' : 'limit';
      const orderCtx =
        (isSL || isTP) && entryContext ? resolveOrderEntryContext(order, entryContext) : null;

      let pnlUsd: number | null = null;
      let pnlPct: number | null = null;
      if (orderCtx) {
        const pnl = computeNetAdjustedPnl({
          entryPrice: orderCtx.entryPrice,
          targetPrice: effectivePx,
          amount: orderCtx.amount,
          side: orderCtx.side,
          isInverse: orderCtx.isInverse,
          contracts: orderCtx.contracts,
          contractSize: orderCtx.contractSize,
          entryFeeRate: effectiveMakerFee,
          exitFeeRate: isTP ? effectiveMakerFee : effectiveTakerFee,
          useNet: prefs.netPnlMode,
        });
        if (pnl) {
          pnlUsd = pnl.pnlUsd;
          pnlPct = pnl.pnlPct;
        }
      }

      const rrText =
        kind === 'tp' && slRiskAbs > 0 && pnlUsd !== null && pnlUsd > 0
          ? ` · ${(pnlUsd / slRiskAbs).toFixed(1)}R`
          : '';

      const isProfit =
        kind === 'limit'
          ? order.side === 'buy'
          : pnlUsd !== null
            ? pnlUsd >= 0
            : kind === 'tp';

      const beyondLiq =
        kind === 'sl' &&
        isSlBeyondLiquidation({
          slPrice: effectivePx,
          liquidationPrice: activePosition?.liquidation_price,
          positionSide: orderCtx?.side || activePosition?.side,
        });

      return {
        id: `order-${order.id}`,
        order,
        orderCtx,
        kind,
        price: effectivePx,
        isPending,
        isProfit,
        beyondLiq,
        text: formatBracketLabel(order, pnlUsd, pnlPct, rrText, effectivePx),
      };
    });
  }, [
    openOrders,
    entryContext,
    pendingModification,
    optimisticModification,
    activePosition?.liquidation_price,
    activePosition?.side,
    prefs.netPnlMode,
    effectiveMakerFee,
    effectiveTakerFee,
    effectiveCompactMobile,
  ]);

  // Build Draft Preview Pill Specs (Phase 2 & 3 Pre-Trade Draggable Lines)
  const draftPillSpecs = useMemo(() => {
    if (
      !prefs.showDraftPreview ||
      !draftState ||
      !draftState.active ||
      (!draftState.tpEnabled && !draftState.slEnabled)
    ) {
      return [];
    }
    const items: Array<{
      key: string;
      kind: DraftDragKind;
      pillKind: 'entry' | 'tp' | 'sl';
      price: number;
      label: string;
      subLabel: string;
    }> = [];

    const effEntry =
      activeDraftDrag?.kind === 'entry' ? activeDraftDrag.price : draftState.entryPrice;
    const effSl =
      activeDraftDrag?.kind === 'sl' ? activeDraftDrag.price : Number(draftState.slPrice || 0);
    const sideNorm: 'long' | 'short' = draftState.side === 'Buy' ? 'long' : 'short';
    const qty = Math.max(0, Number(draftState.baseAmount || 0));

    if (effEntry > 0 && draftState.orderType !== 'Market') {
      items.push({
        key: 'draft-entry',
        kind: 'entry',
        pillKind: 'entry',
        price: effEntry,
        label: `DRAFT ${draftState.side.toUpperCase()}`,
        subLabel: formatPrice ? formatPrice(effEntry) : formatShortPrice(effEntry),
      });
    }

    const slRiskAbs = (() => {
      if (!draftState.slEnabled || effSl <= 0 || effEntry <= 0 || qty <= 0) return 0;
      const slPnl = computeNetAdjustedPnl({
        entryPrice: effEntry,
        targetPrice: effSl,
        amount: qty,
        side: sideNorm,
        entryFeeRate: effectiveMakerFee,
        exitFeeRate: effectiveTakerFee,
        useNet: prefs.netPnlMode,
      });
      return slPnl && slPnl.pnlUsd < 0 ? Math.abs(slPnl.pnlUsd) : 0;
    })();

    if (draftState.tpEnabled && draftState.multiTpEnabled && draftState.tpLadder && draftState.tpLadder.length > 0) {
      draftState.tpLadder.forEach((tier) => {
        const dragKey: DraftDragKind = `tp_ladder:${tier.id}`;
        const px = activeDraftDrag?.kind === dragKey ? activeDraftDrag.price : tier.price;
        if (px <= 0) return;
        const sliceQty = qty * (tier.pctShare / 100);
        const pnl =
          effEntry > 0 && sliceQty > 0
            ? computeNetAdjustedPnl({
                entryPrice: effEntry,
                targetPrice: px,
                amount: sliceQty,
                side: sideNorm,
                entryFeeRate: effectiveMakerFee,
                exitFeeRate: effectiveMakerFee,
                useNet: prefs.netPnlMode,
              })
            : null;
        const rrTxt =
          slRiskAbs > 0 && pnl && pnl.pnlUsd > 0
            ? ` · ${(pnl.pnlUsd / (slRiskAbs * (tier.pctShare / 100))).toFixed(1)}R`
            : '';
        items.push({
          key: `draft-${dragKey}`,
          kind: dragKey,
          pillKind: 'tp',
          price: px,
          label: effectiveCompactMobile ? tier.label : `DRAFT ${tier.label} (${tier.pctShare}%)`,
          subLabel: pnl
            ? effectiveCompactMobile
              ? formatMicroUsd(pnl.pnlUsd)
              : `${formatCompactPnl(pnl.pnlUsd, pnl.pnlPct)}${rrTxt}`
            : formatShortPrice(px),
        });
      });
    } else if (draftState.tpEnabled) {
      const effTp =
        activeDraftDrag?.kind === 'tp' ? activeDraftDrag.price : Number(draftState.tpPrice || 0);
      if (effTp > 0) {
        const pnl =
          effEntry > 0 && qty > 0
            ? computeNetAdjustedPnl({
                entryPrice: effEntry,
                targetPrice: effTp,
                amount: qty,
                side: sideNorm,
                entryFeeRate: effectiveMakerFee,
                exitFeeRate: effectiveMakerFee,
                useNet: prefs.netPnlMode,
              })
            : null;
        const rrTxt =
          slRiskAbs > 0 && pnl && pnl.pnlUsd > 0 ? ` · ${(pnl.pnlUsd / slRiskAbs).toFixed(1)}R` : '';
        items.push({
          key: 'draft-tp',
          kind: 'tp',
          pillKind: 'tp',
          price: effTp,
          label: effectiveCompactMobile ? 'TP' : 'DRAFT TP',
          subLabel: pnl
            ? effectiveCompactMobile
              ? formatMicroUsd(pnl.pnlUsd)
              : `${formatCompactPnl(pnl.pnlUsd, pnl.pnlPct)}${rrTxt}`
            : formatShortPrice(effTp),
        });
      }
    }

    if (draftState.slEnabled && effSl > 0) {
      const pnl =
        effEntry > 0 && qty > 0
          ? computeNetAdjustedPnl({
              entryPrice: effEntry,
              targetPrice: effSl,
              amount: qty,
              side: sideNorm,
              entryFeeRate: effectiveMakerFee,
              exitFeeRate: effectiveTakerFee,
              useNet: prefs.netPnlMode,
            })
          : null;
      items.push({
        key: 'draft-sl',
        kind: 'sl',
        pillKind: 'sl',
        price: effSl,
        label: effectiveCompactMobile ? 'SL' : 'DRAFT SL',
        subLabel: pnl
          ? effectiveCompactMobile
            ? formatMicroUsd(pnl.pnlUsd)
            : formatCompactPnl(pnl.pnlUsd, pnl.pnlPct)
          : formatShortPrice(effSl),
      });
    }

    return items;
  }, [
    draftState,
    activeDraftDrag,
    prefs.netPnlMode,
    prefs.showDraftPreview,
    effectiveMakerFee,
    effectiveTakerFee,
    formatPrice,
    effectiveCompactMobile,
  ]);

  const applyPillVisualStyle = (
    el: HTMLDivElement,
    opts: {
      kind: 'entry' | 'sl' | 'tp' | 'limit';
      isProfit: boolean;
      isDarkMode: boolean;
      isBeingDragged?: boolean;
      isUnlocked?: boolean;
      isPending?: boolean;
      isDanger?: boolean;
      isDraft?: boolean;
      rightPx: number;
    }
  ) => {
    const {
      kind,
      isProfit,
      isDarkMode,
      isBeingDragged,
      isUnlocked,
      isPending,
      isDanger,
      isDraft,
      rightPx,
    } = opts;

    let bg: string;
    let border: string;
    let textColor: string;
    let shadow: string;

    if (isDarkMode) {
      if (isDraft) {
        bg = kind === 'tp' ? '#052e20e6' : kind === 'sl' ? '#3a0915e6' : '#082f49e6';
        border = kind === 'tp' ? '#34d399' : kind === 'sl' ? '#fb7185' : '#38bdf8';
        textColor = '#f8fafc';
      } else if (kind === 'limit') {
        bg = isProfit ? '#042a22' : '#330c18';
        border = isProfit ? '#14b8a6' : '#f43f5e';
        textColor = isProfit ? '#ccfbf1' : '#ffe4e6';
      } else if (isProfit) {
        bg = kind === 'entry' ? '#042f24' : '#052e20';
        border = kind === 'entry' ? '#34d399' : '#22c55e';
        textColor = '#ecfdf5';
      } else {
        bg = kind === 'entry' ? '#420a18' : '#3a0915';
        border = kind === 'entry' ? '#fb7185' : '#ef4444';
        textColor = '#ffe4e6';
      }
      shadow = '0 2px 10px rgba(0, 0, 0, 0.88)';
    } else {
      if (isDraft) {
        bg = kind === 'tp' ? '#ecfdf5f2' : kind === 'sl' ? '#fff1f2f2' : '#f0f9fff2';
        border = kind === 'tp' ? '#10b981' : kind === 'sl' ? '#f43f5e' : '#0284c7';
        textColor = '#0f172a';
      } else if (isProfit) {
        bg = '#ecfdf5';
        border = '#10b981';
        textColor = '#064e3b';
      } else {
        bg = '#fff1f2';
        border = '#f43f5e';
        textColor = '#881337';
      }
      shadow = '0 2px 6px rgba(15, 23, 42, 0.16)';
    }

    if (isDanger) {
      border = '#ef4444';
      shadow = '0 0 0 2px #ef4444, 0 0 14px rgba(239, 68, 68, 0.75)';
    } else if (isBeingDragged) {
      shadow = isDarkMode
        ? '0 0 0 2px #f59e0b, 0 4px 14px rgba(0, 0, 0, 0.92)'
        : '0 0 0 2px #f59e0b, 0 4px 10px rgba(15, 23, 42, 0.22)';
    } else if (isUnlocked) {
      shadow = isDarkMode
        ? '0 0 0 1.5px #38bdf8, 0 0 14px rgba(56, 189, 248, 0.45)'
        : '0 0 0 1.5px #0284c7, 0 4px 12px rgba(2, 132, 199, 0.25)';
    } else if (isPending) {
      shadow = isDarkMode
        ? '0 0 0 1.5px #fbbf24, 0 2px 10px rgba(0, 0, 0, 0.85)'
        : '0 0 0 1.5px #f59e0b, 0 2px 6px rgba(15, 23, 42, 0.16)';
    }

    el.style.right = `${rightPx}px`;
    el.style.maxWidth = `calc(100% - ${rightPx + 8}px)`;
    el.style.backgroundColor = bg;
    el.style.borderColor = border;
    el.style.borderStyle = isDraft ? 'dashed' : 'solid';
    el.style.borderLeftColor = kind === 'entry' ? (isDarkMode ? '#38bdf8' : '#0284c7') : border;
    el.style.borderLeftWidth = kind === 'entry' ? '3px' : '1px';
    el.style.color = textColor;
    el.style.boxShadow = shadow;
  };

  // Drag handler for Pre-Trade Draft Preview Pills
  const startDraftPillDrag = (kind: DraftDragKind, e: React.PointerEvent<HTMLElement>) => {
    if (!series || !containerElRef.current || !draftState) return;
    if (prefs.interactionMode === 'locked') return;
    e.stopPropagation();
    e.preventDefault();

    const hostEl = containerElRef.current;
    const pointerId = e.pointerId;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(pointerId);
    } catch {
      // ignore
    }

    const computeSnappedDraftPrice = (clientY: number, shiftKey: boolean, altKey: boolean) => {
      const rect = hostEl.getBoundingClientRect();
      const clampedY = Math.max(0, Math.min(rect.height, clientY - rect.top));
      const raw = series.coordinateToPrice(clampedY as any);
      const num = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(num) || num <= 0) return null;

      const dragType: 'tp' | 'sl' | 'buy' | 'sell' =
        kind === 'sl'
          ? 'sl'
          : kind === 'tp' || kind.startsWith('tp_ladder:')
            ? 'tp'
            : draftState.side === 'Buy'
              ? 'buy'
              : 'sell';

      const snap = resolveSmartBracketSnap({
        rawPrice: num,
        dragType,
        currentPrice: livePriceRef.current || currentPrice || draftState.entryPrice,
        walls: wallsRef?.current,
        candles: candlesRef?.current,
        wallSnapEnabled: prefs.wallSnapEnabled,
        shiftKey,
        altKey,
      });
      return snap;
    };

    const emitLivePatch = (px: number) => {
      if (kind === 'entry') {
        emitDraftBracketPatchFromChart({ symbol, entryPrice: px });
      } else if (kind === 'tp') {
        emitDraftBracketPatchFromChart({ symbol, tpPrice: px });
      } else if (kind === 'sl') {
        const patch: { symbol: string; slPrice: number; tpPrice?: number } = {
          symbol,
          slPrice: px,
        };
        if (prefs.rrLockRatio && draftState.entryPrice > 0 && !draftState.multiTpEnabled) {
          const mirroredTp = computeMirroredTpFromSl({
            entryPrice: draftState.entryPrice,
            slPrice: px,
            side: draftState.side === 'Buy' ? 'long' : 'short',
            rrRatio: prefs.rrLockRatio,
          });
          if (mirroredTp && mirroredTp > 0) {
            patch.tpPrice = mirroredTp;
          }
        }
        emitDraftBracketPatchFromChart(patch);
      } else if (kind.startsWith('tp_ladder:')) {
        const tierId = kind.slice('tp_ladder:'.length);
        emitDraftBracketPatchFromChart({ symbol, tpLadderId: tierId, tpLadderPrice: px });
      }
    };

    const onMove = (ev: PointerEvent) => {
      const snap = computeSnappedDraftPrice(ev.clientY, ev.shiftKey, ev.altKey);
      if (!snap) return;
      const next = { kind, price: snap.price, snapLabel: snap.snapLabel || undefined };
      activeDraftDragRef.current = next;
      setActiveDraftDrag(next);
      emitLivePatch(snap.price);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
      activeDraftDragRef.current = null;
      setActiveDraftDrag(null);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        cleanup();
      }
    };

    const onUp = (ev: PointerEvent) => {
      const snap = computeSnappedDraftPrice(ev.clientY, ev.shiftKey, ev.altKey);
      if (snap) {
        emitLivePatch(snap.price);
      }
      cleanup();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
  };

  // Imperative 60fps sync for Shaded R:R Zones, Entry Pill, Order Pills, and Draft Pills
  const syncPositionsAndLivePnl = useMemo(() => {
    return () => {
      if (!series) return;

      let priceScaleWidth = 68;
      try {
        const measured = chart?.priceScale('right')?.width();
        if (measured && Number.isFinite(measured) && measured > 24) {
          priceScaleWidth = measured;
        }
      } catch {
        // ignore if chart is tearing down
      }
      const rightLaneOffsetPx = Math.round(priceScaleWidth) + 54;

      const paneHeight = containerElRef.current?.clientHeight || 600;
      const paneWidth = containerElRef.current?.clientWidth || 900;
      const measuredCompact = paneWidth < 560;
      if (isCompactMobile !== measuredCompact && !forceCompactMobileRef.current) {
        setIsCompactMobile(measuredCompact);
      }
      const compactNow = Boolean(forceCompactMobileRef.current || measuredCompact);
      isCompactMobileRef.current = compactNow;
      const effectiveRightLaneOffsetPx = compactNow
        ? Math.round(priceScaleWidth) + 34
        : rightLaneOffsetPx;
      const minY = compactNow ? 28 : 14;
      const maxY = Math.max(minY + 24, paneHeight - (compactNow ? 26 : 36));
      const minGapPx = compactNow ? 20 : 27;

      const rows: { key: string; kind: OccupiedTradePillBox['kind']; el: HTMLDivElement; y: number }[] = [];
      const activeDrag = dragPreviewRef.current;
      const entryBracketDrag = entryBracketDragPreviewRef?.current ?? null;
      const livePxNow = livePriceRef.current > 0 ? livePriceRef.current : currentPrice;

      // 0. Shaded Risk / Reward Zone Overlay + 1px Vertical Double-Arrow Dollar Gap Indicator
      const tpZoneEl = tpZoneElRef.current;
      const slZoneEl = slZoneElRef.current;
      const measureRightPx = compactNow
        ? Math.min(effectiveRightLaneOffsetPx + 104, Math.max(effectiveRightLaneOffsetPx + 76, paneWidth - 64))
        : Math.min(
            Math.max(effectiveRightLaneOffsetPx + 235, Math.round(paneWidth * 0.34)),
            Math.max(effectiveRightLaneOffsetPx + 120, paneWidth - 88)
          );

      const formatDollarGap = (deltaPrice: number, pnlUsd: number | null, isTpSide: boolean): string => {
        const absDelta = Math.abs(deltaPrice);
        const pxGapStr =
          absDelta >= 1000
            ? `$${absDelta.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : absDelta >= 1
              ? `$${absDelta.toFixed(2)}`
              : absDelta >= 0.01
                ? `$${absDelta.toFixed(4)}`
                : `$${absDelta.toFixed(6)}`;
        if (pnlUsd !== null && Number.isFinite(pnlUsd)) {
          if (compactNow) {
            return formatMicroUsd(pnlUsd);
          }
          const sign = pnlUsd >= 0 ? '+' : '-';
          const absPnl = Math.abs(pnlUsd);
          const pnlStr =
            absPnl >= 1000
              ? absPnl.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              : absPnl >= 1
                ? absPnl.toFixed(2)
                : absPnl.toFixed(3);
          return `${sign}$${pnlStr} · Δ ${pxGapStr}`;
        }
        return `${isTpSide ? '+' : '-'}Δ ${pxGapStr}`;
      };

      const updateZoneAndArrow = (
        zoneEl: HTMLDivElement | null,
        measureEl: HTMLDivElement | null,
        measureLabelEl: HTMLSpanElement | null,
        priceEntry: number,
        priceTarget: number,
        pnlUsd: number | null,
        isTpSide: boolean
      ) => {
        const hideAll = () => {
          if (zoneEl) zoneEl.style.opacity = '0';
          if (measureEl) measureEl.style.opacity = '0';
        };
        if (priceEntry <= 0 || priceTarget <= 0) {
          hideAll();
          return;
        }
        const yA = series.priceToCoordinate(priceEntry as any);
        const yB = series.priceToCoordinate(priceTarget as any);
        if (
          yA === null ||
          yA === undefined ||
          yB === null ||
          yB === undefined ||
          !Number.isFinite(Number(yA)) ||
          !Number.isFinite(Number(yB))
        ) {
          hideAll();
          return;
        }
        const top = Math.max(0, Math.min(Number(yA), Number(yB)));
        const bottom = Math.min(paneHeight, Math.max(Number(yA), Number(yB)));
        const h = Math.max(0, bottom - top);
        if (h < 1) {
          hideAll();
          return;
        }

        if (zoneEl) {
          if (prefs.showRrZones) {
            zoneEl.style.right = `${Math.round(priceScaleWidth)}px`;
            zoneEl.style.transform = `translate3d(0, ${Math.round(top)}px, 0)`;
            zoneEl.style.height = `${Math.round(h)}px`;
            zoneEl.style.opacity = '1';
          } else {
            zoneEl.style.opacity = '0';
          }
        }

        if (measureEl) {
          if (h < 12) {
            measureEl.style.opacity = '0';
          } else {
            measureEl.style.right = `${measureRightPx}px`;
            measureEl.style.transform = `translate3d(0, ${Math.round(top)}px, 0)`;
            measureEl.style.height = `${Math.round(h)}px`;
            measureEl.style.opacity = '1';
            if (measureLabelEl) {
              if (h < 28) {
                measureLabelEl.style.display = 'none';
              } else {
                const txt = formatDollarGap(priceTarget - priceEntry, pnlUsd, isTpSide);
                if (measureLabelEl.textContent !== txt) {
                  measureLabelEl.textContent = txt;
                }
                measureLabelEl.style.display = 'inline-flex';
              }
            }
          }
        }
      };

      const primarySlSpec = orderSpecs.find((s) => s.kind === 'sl');
      const primaryTpSpec = orderSpecs.find((s) => s.kind === 'tp');
      const liveZoneEntry = entryContext?.entryPrice || 0;
      const liveZoneTp =
        entryBracketDrag?.type === 'tp' && entryBracketDrag.price > 0
          ? entryBracketDrag.price
          : primaryTpSpec
            ? activeDrag && activeDrag.orderId === primaryTpSpec.order.id
              ? activeDrag.price
              : primaryTpSpec.price
            : 0;
      const liveZoneSl =
        entryBracketDrag?.type === 'sl' && entryBracketDrag.price > 0
          ? entryBracketDrag.price
          : primarySlSpec
            ? activeDrag && activeDrag.orderId === primarySlSpec.order.id
              ? activeDrag.price
              : primarySlSpec.price
            : 0;

      const draftActiveValid = Boolean(
        prefs.showDraftPreview &&
          draftState &&
          draftState.active &&
          (draftState.tpEnabled || draftState.slEnabled)
      );
      const draftDragCur = activeDraftDragRef.current;
      const draftZoneEntry =
        draftActiveValid && draftState
          ? draftDragCur?.kind === 'entry'
            ? draftDragCur.price
            : draftState.entryPrice
          : 0;
      const draftZoneTp =
        draftActiveValid && draftState && draftState.tpEnabled
          ? draftState.multiTpEnabled && draftState.tpLadder && draftState.tpLadder.length > 0
            ? (() => {
                const lastTier = draftState.tpLadder[draftState.tpLadder.length - 1];
                const lastKey: DraftDragKind = `tp_ladder:${lastTier.id}`;
                return draftDragCur?.kind === lastKey ? draftDragCur.price : lastTier.price;
              })()
            : draftDragCur?.kind === 'tp'
              ? draftDragCur.price
              : Number(draftState.tpPrice || 0)
          : 0;
      const draftZoneSl =
        draftActiveValid && draftState && draftState.slEnabled
          ? draftDragCur?.kind === 'sl'
            ? draftDragCur.price
            : Number(draftState.slPrice || 0)
          : 0;

      if (liveZoneEntry > 0 && (liveZoneTp > 0 || liveZoneSl > 0)) {
        const tpCtx = primaryTpSpec?.orderCtx || entryContext;
        const slCtx = primarySlSpec?.orderCtx || entryContext;
        const liveTpPnl =
          liveZoneTp > 0 && tpCtx
            ? computeNetAdjustedPnl({
                entryPrice: liveZoneEntry,
                targetPrice: liveZoneTp,
                amount: tpCtx.amount,
                side: tpCtx.side,
                isInverse: tpCtx.isInverse,
                contracts: tpCtx.contracts,
                contractSize: tpCtx.contractSize,
                entryFeeRate: effectiveMakerFee,
                exitFeeRate: effectiveMakerFee,
                useNet: prefs.netPnlMode,
              })
            : null;
        const liveSlPnl =
          liveZoneSl > 0 && slCtx
            ? computeNetAdjustedPnl({
                entryPrice: liveZoneEntry,
                targetPrice: liveZoneSl,
                amount: slCtx.amount,
                side: slCtx.side,
                isInverse: slCtx.isInverse,
                contracts: slCtx.contracts,
                contractSize: slCtx.contractSize,
                entryFeeRate: effectiveMakerFee,
                exitFeeRate: effectiveTakerFee,
                useNet: prefs.netPnlMode,
              })
            : null;
        updateZoneAndArrow(
          tpZoneEl,
          tpMeasureElRef.current,
          tpMeasureLabelRef.current,
          liveZoneEntry,
          liveZoneTp,
          liveTpPnl ? liveTpPnl.pnlUsd : null,
          true
        );
        updateZoneAndArrow(
          slZoneEl,
          slMeasureElRef.current,
          slMeasureLabelRef.current,
          liveZoneEntry,
          liveZoneSl,
          liveSlPnl ? liveSlPnl.pnlUsd : null,
          false
        );
      } else if (draftZoneEntry > 0 && draftState) {
        const dSide: 'long' | 'short' = draftState.side === 'Buy' ? 'long' : 'short';
        const dQty = Math.max(0, Number(draftState.baseAmount || 0));
        const draftTpPnl =
          draftZoneTp > 0 && dQty > 0
            ? computeNetAdjustedPnl({
                entryPrice: draftZoneEntry,
                targetPrice: draftZoneTp,
                amount: dQty,
                side: dSide,
                entryFeeRate: effectiveMakerFee,
                exitFeeRate: effectiveMakerFee,
                useNet: prefs.netPnlMode,
              })
            : null;
        const draftSlPnl =
          draftZoneSl > 0 && dQty > 0
            ? computeNetAdjustedPnl({
                entryPrice: draftZoneEntry,
                targetPrice: draftZoneSl,
                amount: dQty,
                side: dSide,
                entryFeeRate: effectiveMakerFee,
                exitFeeRate: effectiveTakerFee,
                useNet: prefs.netPnlMode,
              })
            : null;
        updateZoneAndArrow(
          tpZoneEl,
          tpMeasureElRef.current,
          tpMeasureLabelRef.current,
          draftZoneEntry,
          draftZoneTp,
          draftTpPnl ? draftTpPnl.pnlUsd : null,
          true
        );
        updateZoneAndArrow(
          slZoneEl,
          slMeasureElRef.current,
          slMeasureLabelRef.current,
          draftZoneEntry,
          draftZoneSl,
          draftSlPnl ? draftSlPnl.pnlUsd : null,
          false
        );
      } else {
        updateZoneAndArrow(tpZoneEl, tpMeasureElRef.current, tpMeasureLabelRef.current, 0, 0, null, true);
        updateZoneAndArrow(slZoneEl, slMeasureElRef.current, slMeasureLabelRef.current, 0, 0, null, false);
      }

      // 1. Entry Live P/L Pill
      const entryEl = entryBadgeElRef.current;
      const entryTxtEl = entryBadgeTextRef.current;
      if (entryEl && entryTxtEl && entryContext) {
        const livePx = livePxNow > 0 ? livePxNow : entryContext.entryPrice;
        const livePnl = computeNetAdjustedPnl({
          entryPrice: entryContext.entryPrice,
          targetPrice: livePx,
          amount: entryContext.amount,
          side: entryContext.side,
          isInverse: entryContext.isInverse,
          contracts: entryContext.contracts,
          contractSize: entryContext.contractSize,
          entryFeeRate: effectiveMakerFee,
          exitFeeRate: effectiveTakerFee,
          useNet: prefs.netPnlMode,
        });
        const yCoord = series.priceToCoordinate(entryContext.entryPrice as any);
        if (livePnl && yCoord !== null && yCoord !== undefined && Number.isFinite(Number(yCoord))) {
          const rawY = Number(yCoord);
          const offPrefix = rawY < minY ? '▲ ' : rawY > maxY ? '▼ ' : '';
          const isProfit = livePnl.pnlUsd >= 0;
          if (entryInProfitRef.current !== isProfit) {
            entryInProfitRef.current = isProfit;
            setEntryInProfit(isProfit);
          }
          const sideText =
            entryContext.source === 'spot_bracket'
              ? (compactNow ? 'SP' : 'SPOT')
              : entryContext.side === 'long'
                ? (compactNow ? 'L' : 'LONG')
                : (compactNow ? 'S' : 'SHORT');
          const levText = !compactNow && entryContext.leverage ? ` ${entryContext.leverage}x` : '';
          const netTag = !compactNow && prefs.netPnlMode ? 'Net ' : '';
          const mobileNetSuffix = compactNow && prefs.netPnlMode ? '·N' : '';
          entryTxtEl.textContent = compactNow
            ? `${offPrefix}${sideText}${mobileNetSuffix} ${formatMicroUsd(livePnl.pnlUsd)}`
            : `${offPrefix}${sideText}${levText} · ${netTag}${formatCompactPnl(
                livePnl.pnlUsd,
                livePnl.pnlPct
              )}`;
          applyPillVisualStyle(entryEl, {
            kind: 'entry',
            isProfit,
            isDarkMode: isDark,
            rightPx: effectiveRightLaneOffsetPx,
          });
          entryEl.style.opacity = offPrefix ? '0.88' : '1';
          rows.push({ key: '__entry__', kind: 'entry', el: entryEl, y: Math.max(minY, Math.min(maxY, rawY)) });
        } else {
          entryEl.style.opacity = '0';
        }
      } else if (entryEl) {
        entryEl.style.opacity = '0';
      }

      // 2. SL / TP / Limit Pills
      let liveSlRiskAbs = 0;
      if (primarySlSpec && primarySlSpec.orderCtx) {
        const slEffPx =
          activeDrag && activeDrag.orderId === primarySlSpec.order.id
            ? activeDrag.price
            : primarySlSpec.price;
        const slLivePnl = computeNetAdjustedPnl({
          entryPrice: primarySlSpec.orderCtx.entryPrice,
          targetPrice: slEffPx,
          amount: primarySlSpec.orderCtx.amount,
          side: primarySlSpec.orderCtx.side,
          isInverse: primarySlSpec.orderCtx.isInverse,
          contracts: primarySlSpec.orderCtx.contracts,
          contractSize: primarySlSpec.orderCtx.contractSize,
          entryFeeRate: effectiveMakerFee,
          exitFeeRate: effectiveTakerFee,
          useNet: prefs.netPnlMode,
        });
        if (slLivePnl && slLivePnl.pnlUsd < 0) {
          liveSlRiskAbs = Math.abs(slLivePnl.pnlUsd);
        }
      }
      const isSlBeingDragged = Boolean(
        primarySlSpec && activeDrag && activeDrag.orderId === primarySlSpec.order.id
      );

      for (const spec of orderSpecs) {
        const el = badgeElementsRef.current.get(spec.id);
        if (!el) continue;

        const isBeingDragged = Boolean(activeDrag && activeDrag.orderId === spec.order.id);
        const effPrice = isBeingDragged ? activeDrag!.price : spec.price;
        const yCoord = series.priceToCoordinate(effPrice as any);

        if (yCoord === null || yCoord === undefined || !Number.isFinite(Number(yCoord))) {
          el.style.opacity = '0';
          continue;
        }

        const rawY = Number(yCoord);
        const offPrefix = !isBeingDragged ? (rawY < minY ? '▲ ' : rawY > maxY ? '▼ ' : '') : '';

        let displayText = spec.text;
        let isProfit = spec.isProfit;
        let beyondLiq = spec.beyondLiq;

        if ((isBeingDragged || (spec.kind === 'tp' && isSlBeingDragged)) && spec.orderCtx) {
          const dragPnl = computeNetAdjustedPnl({
            entryPrice: spec.orderCtx.entryPrice,
            targetPrice: effPrice,
            amount: spec.orderCtx.amount,
            side: spec.orderCtx.side,
            isInverse: spec.orderCtx.isInverse,
            contracts: spec.orderCtx.contracts,
            contractSize: spec.orderCtx.contractSize,
            entryFeeRate: effectiveMakerFee,
            exitFeeRate: spec.kind === 'tp' ? effectiveMakerFee : effectiveTakerFee,
            useNet: prefs.netPnlMode,
          });
          if (dragPnl) {
            isProfit = dragPnl.pnlUsd >= 0;
            const liveRrText =
              spec.kind === 'tp' && liveSlRiskAbs > 0 && dragPnl.pnlUsd > 0
                ? ` · ${(dragPnl.pnlUsd / liveSlRiskAbs).toFixed(1)}R`
                : '';
            displayText = formatBracketLabel(
              spec.order,
              dragPnl.pnlUsd,
              dragPnl.pnlPct,
              liveRrText,
              effPrice
            );
          }
        }

        if (isBeingDragged && spec.kind === 'sl') {
          beyondLiq = isSlBeyondLiquidation({
            slPrice: effPrice,
            liquidationPrice: activePosition?.liquidation_price,
            positionSide: spec.orderCtx?.side || activePosition?.side,
          });
        }

        const finalDisplayText = offPrefix ? `${offPrefix}${displayText}` : displayText;
        const textSpan = badgeTextElementsRef.current.get(spec.id);
        if (textSpan && textSpan.textContent !== finalDisplayText) {
          textSpan.textContent = finalDisplayText;
        }

        const distSpan = badgeDistElementsRef.current.get(spec.id);
        if (distSpan) {
          const showDistHere = !compactNow || isBeingDragged || unlockedOrderId === spec.order.id;
          const dist = showDistHere ? formatLiveDistancePct(effPrice, livePxNow) : null;
          if (dist) {
            distSpan.textContent = dist.label;
            distSpan.style.display = 'inline';
            distSpan.style.color = dist.isNear ? '#fbbf24' : '';
            distSpan.style.fontWeight = dist.isNear ? '900' : '700';
          } else {
            distSpan.style.display = 'none';
          }
        }

        const warnSpan = badgeWarnElementsRef.current.get(spec.id);
        if (warnSpan) {
          warnSpan.style.display = beyondLiq ? 'inline-flex' : 'none';
        }

        const snapSpan = badgeSnapElementsRef.current.get(spec.id);
        if (snapSpan) {
          const snapTxt = isBeingDragged ? activeDrag?.snapLabel || '' : '';
          if (snapTxt) {
            snapSpan.textContent = snapTxt;
            snapSpan.style.display = 'inline-flex';
          } else {
            snapSpan.style.display = 'none';
          }
        }

        applyPillVisualStyle(el, {
          kind: spec.kind,
          isProfit,
          isDarkMode: isDark,
          isBeingDragged,
          isUnlocked: unlockedOrderId === spec.order.id,
          isPending: spec.isPending,
          isDanger: beyondLiq,
          rightPx: effectiveRightLaneOffsetPx,
        });
        el.style.opacity = offPrefix ? '0.88' : '1';
        rows.push({ key: spec.id, kind: spec.kind, el, y: Math.max(minY, Math.min(maxY, rawY)) });
      }

      // 3. Draft Preview Pills
      for (const d of draftPillSpecs) {
        const el = draftBadgeElementsRef.current.get(d.key);
        if (!el) continue;
        const yCoord = series.priceToCoordinate(d.price as any);
        if (yCoord === null || yCoord === undefined || !Number.isFinite(Number(yCoord))) {
          el.style.opacity = '0';
          continue;
        }
        const rawY = Number(yCoord);
        applyPillVisualStyle(el, {
          kind: d.pillKind,
          isProfit: d.pillKind === 'tp',
          isDarkMode: isDark,
          isBeingDragged: activeDraftDragRef.current?.kind === d.kind,
          isDraft: true,
          rightPx: effectiveRightLaneOffsetPx,
        });
        el.style.opacity = '0.96';
        rows.push({ key: d.key, kind: 'draft', el, y: Math.max(minY, Math.min(maxY, rawY)) });
      }

      // 4. Anti-collision vertical nudging (clears Liquidation label & viewport edges)
      const liqPrice = Number(activePosition?.liquidation_price || 0);
      let liqY: number | null = null;
      if (Number.isFinite(liqPrice) && liqPrice > 0) {
        const rawLiqY = series.priceToCoordinate(liqPrice as any);
        if (rawLiqY !== null && rawLiqY !== undefined && Number.isFinite(Number(rawLiqY))) {
          liqY = Number(rawLiqY);
        }
      }

      rows.sort((a, b) => a.y - b.y);
      const dodgeLiquidation = () => {
        if (liqY === null) return;
        for (const row of rows) {
          if (Math.abs(row.y - liqY) < minGapPx) {
            row.y = row.y >= liqY ? liqY + minGapPx : liqY - minGapPx;
          }
        }
        rows.sort((a, b) => a.y - b.y);
      };

      dodgeLiquidation();
      for (let i = 1; i < rows.length; i++) {
        if (rows[i].y - rows[i - 1].y < minGapPx) {
          rows[i].y = rows[i - 1].y + minGapPx;
        }
      }
      if (rows.length > 0 && rows[rows.length - 1].y > maxY) {
        rows[rows.length - 1].y = maxY;
        for (let i = rows.length - 2; i >= 0; i--) {
          if (rows[i + 1].y - rows[i].y < minGapPx) {
            rows[i].y = rows[i + 1].y - minGapPx;
          }
        }
        dodgeLiquidation();
      }

      const pillHalfH = compactNow ? 9 : 12;
      const rightInsetInCanvas = Math.max(0, effectiveRightLaneOffsetPx - Math.round(priceScaleWidth));
      const publishedBoxes: OccupiedTradePillBox[] = [];
      for (const row of rows) {
        const clampedY = Math.max(minY, Math.min(maxY, row.y));
        row.el.style.transform = `translate3d(0, ${Math.round(clampedY - pillHalfH)}px, 0)`;
        if (tradePillBoxesRef) {
          const measuredW = row.el.offsetWidth || (compactNow ? 136 : 240);
          const measuredH = row.el.offsetHeight || pillHalfH * 2;
          const halfH = Math.max(pillHalfH, Math.ceil(measuredH / 2));
          publishedBoxes.push({
            key: row.key,
            kind: row.kind,
            rightInset: rightInsetInCanvas,
            width: measuredW,
            height: measuredH,
            y1: clampedY - halfH,
            y2: clampedY + halfH,
            centerY: clampedY,
          });
        }
      }
      if (tradePillBoxesRef) {
        tradePillBoxesRef.current = publishedBoxes;
        const sig = publishedBoxes
          .map((b) => `${b.key}:${b.rightInset}:${Math.round(b.width / 8)}:${Math.round(b.centerY / 2)}`)
          .join('|');
        if (sig !== prevTradeBoxesSigRef.current) {
          prevTradeBoxesSigRef.current = sig;
          onTradePillBoxesChangeRef.current?.();
        }
      }
    };
  }, [
    chart,
    series,
    entryContext,
    activePosition,
    orderSpecs,
    draftPillSpecs,
    draftState,
    isDark,
    dragPreviewRef,
    prefs.netPnlMode,
    prefs.showRrZones,
    prefs.showDraftPreview,
    unlockedOrderId,
    currentPrice,
    effectiveMakerFee,
    effectiveTakerFee,
    tradePillBoxesRef,
  ]);

  const scheduleSyncRef = useRef<() => void>(() => {});
  const scheduleSync = useMemo(() => {
    return () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        syncPositionsAndLivePnl();
      });
    };
  }, [syncPositionsAndLivePnl]);
  scheduleSyncRef.current = scheduleSync;

  useEffect(() => {
    registerDragSyncRef.current = () => scheduleSyncRef.current();
    return () => {
      registerDragSyncRef.current = null;
    };
  }, [registerDragSyncRef]);

  const hasAnyContent = Boolean(
    entryContext ||
      orderSpecs.length > 0 ||
      (draftState && draftState.active && (draftState.tpEnabled || draftState.slEnabled))
  );

  const mobileBarVisible = Boolean(effectiveCompactMobile && hasAnyContent);
  useEffect(() => {
    onMobileControlBarVisibleChange?.(mobileBarVisible);
  }, [mobileBarVisible, onMobileControlBarVisibleChange]);
  useEffect(() => {
    return () => {
      onMobileControlBarVisibleChange?.(false);
    };
  }, [onMobileControlBarVisibleChange]);

  useEffect(() => {
    return () => {
      if (tradePillBoxesRef && prevTradeBoxesSigRef.current !== '') {
        tradePillBoxesRef.current = [];
        prevTradeBoxesSigRef.current = '';
        onTradePillBoxesChangeRef.current?.();
      }
    };
  }, [tradePillBoxesRef]);

  useEffect(() => {
    if (!hasAnyContent || !series || !chart) {
      if (tradePillBoxesRef && prevTradeBoxesSigRef.current !== '') {
        tradePillBoxesRef.current = [];
        prevTradeBoxesSigRef.current = '';
        onTradePillBoxesChangeRef.current?.();
      }
      return;
    }

    const triggerSync = () => scheduleSyncRef.current();
    triggerSync();

    const unsubTicks = subscribeLiveTradeTicks(symbol, exchange, (tick) => {
      if (tick?.price && tick.price > 0) {
        livePriceRef.current = tick.price;
        lastDirectTickAtRef.current = Date.now();
        triggerSync();
      }
    });

    const timeScale = chart.timeScale();
    timeScale.subscribeVisibleLogicalRangeChange(triggerSync);
    timeScale.subscribeSizeChange(triggerSync);

    const overlayHost = containerElRef.current?.parentElement;
    const interactionHost = overlayHost?.parentElement || overlayHost;
    const handlePointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0) triggerSync();
    };
    if (interactionHost) {
      interactionHost.addEventListener('wheel', triggerSync, { passive: true });
      interactionHost.addEventListener('pointermove', handlePointerMove, { passive: true });
      interactionHost.addEventListener('pointerup', triggerSync, { passive: true });
      interactionHost.addEventListener('touchmove', triggerSync, { passive: true });
      interactionHost.addEventListener('touchend', triggerSync, { passive: true });
      interactionHost.addEventListener('dblclick', triggerSync, { passive: true });
    }

    let ro: ResizeObserver | null = null;
    if (overlayHost && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(triggerSync);
      ro.observe(overlayHost);
    }

    return () => {
      unsubTicks();
      try {
        timeScale.unsubscribeVisibleLogicalRangeChange(triggerSync);
        timeScale.unsubscribeSizeChange(triggerSync);
      } catch {
        // ignore
      }
      if (interactionHost) {
        interactionHost.removeEventListener('wheel', triggerSync);
        interactionHost.removeEventListener('pointermove', handlePointerMove);
        interactionHost.removeEventListener('pointerup', triggerSync);
        interactionHost.removeEventListener('touchmove', triggerSync);
        interactionHost.removeEventListener('touchend', triggerSync);
        interactionHost.removeEventListener('dblclick', triggerSync);
      }
      ro?.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [chart, series, symbol, exchange, hasAnyContent, candlesReadyTick]);

  useEffect(() => {
    if (hasAnyContent) {
      scheduleSync();
    }
  }, [
    currentPrice,
    entryContext,
    orderSpecs,
    draftState,
    draftPillSpecs,
    isDark,
    prefs,
    unlockedOrderId,
    editingOrderId,
    activeDraftDrag,
    hasAnyContent,
    scheduleSync,
  ]);

  const commitInlinePriceEdit = (order: OpenLimitOrder) => {
    const parsed = Number(editingPriceInput);
    setEditingOrderId(null);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    if (Math.abs(parsed - order.price) <= Math.max(1e-9, order.price * 0.00001)) return;
    onInlinePriceEdit?.(order, parsed);
    if (prefs.interactionMode === 'click_unlock') {
      onUnlockedOrderChange(null);
    }
  };

  if (!hasAnyContent) return null;

  return (
    <div ref={containerElRef} className="absolute inset-0 pointer-events-none overflow-hidden z-20">
      {/* Shaded Risk / Reward Zones (60fps imperative DOM, never blocks chart interaction) */}
      <div
        ref={tpZoneElRef}
        style={{
          top: 0,
          left: 0,
          opacity: 0,
          willChange: 'transform, height',
          background: isDark
            ? 'linear-gradient(180deg, rgba(16, 185, 129, 0.12) 0%, rgba(16, 185, 129, 0.04) 100%)'
            : 'linear-gradient(180deg, rgba(16, 185, 129, 0.14) 0%, rgba(16, 185, 129, 0.04) 100%)',
          borderTop: '1px dashed rgba(34, 197, 94, 0.35)',
          borderBottom: '1px dashed rgba(34, 197, 94, 0.35)',
        }}
        className="absolute pointer-events-none"
      />
      <div
        ref={slZoneElRef}
        style={{
          top: 0,
          left: 0,
          opacity: 0,
          willChange: 'transform, height',
          background: isDark
            ? 'linear-gradient(180deg, rgba(244, 63, 94, 0.05) 0%, rgba(244, 63, 94, 0.13) 100%)'
            : 'linear-gradient(180deg, rgba(244, 63, 94, 0.05) 0%, rgba(244, 63, 94, 0.14) 100%)',
          borderTop: '1px dashed rgba(244, 63, 94, 0.35)',
          borderBottom: '1px dashed rgba(244, 63, 94, 0.35)',
        }}
        className="absolute pointer-events-none"
      />

      {/* 1px Vertical Double-Arrow Dollar Gap Indicator: Entry <-> TP */}
      <div
        ref={tpMeasureElRef}
        style={{ top: 0, opacity: 0, willChange: 'transform, height' }}
        className="absolute pointer-events-none flex flex-col items-center justify-between w-[1px]"
      >
        <svg width="7" height="5" viewBox="0 0 7 5" className="shrink-0 -mt-[1px] overflow-visible">
          <path d="M3.5 0 L7 5 L0 5 Z" fill={isDark ? 'rgba(52, 211, 153, 0.78)' : 'rgba(16, 185, 129, 0.85)'} />
        </svg>
        <div
          className="flex-1 w-[1px]"
          style={{
            backgroundColor: isDark ? 'rgba(52, 211, 153, 0.48)' : 'rgba(16, 185, 129, 0.58)',
          }}
        />
        <span
          ref={tpMeasureLabelRef}
          style={{
            backgroundColor: isDark ? 'rgba(4, 34, 24, 0.88)' : 'rgba(236, 253, 245, 0.94)',
            borderColor: isDark ? 'rgba(52, 211, 153, 0.48)' : 'rgba(16, 185, 129, 0.6)',
            color: isDark ? '#a7f3d0' : '#065f46',
          }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 items-center px-1.5 py-[1px] rounded border font-mono text-[9.5px] font-bold whitespace-nowrap shadow-sm"
        />
        <svg width="7" height="5" viewBox="0 0 7 5" className="shrink-0 -mb-[1px] overflow-visible">
          <path d="M3.5 5 L7 0 L0 0 Z" fill={isDark ? 'rgba(52, 211, 153, 0.78)' : 'rgba(16, 185, 129, 0.85)'} />
        </svg>
      </div>

      {/* 1px Vertical Double-Arrow Dollar Gap Indicator: Entry <-> SL */}
      <div
        ref={slMeasureElRef}
        style={{ top: 0, opacity: 0, willChange: 'transform, height' }}
        className="absolute pointer-events-none flex flex-col items-center justify-between w-[1px]"
      >
        <svg width="7" height="5" viewBox="0 0 7 5" className="shrink-0 -mt-[1px] overflow-visible">
          <path d="M3.5 0 L7 5 L0 5 Z" fill={isDark ? 'rgba(251, 113, 133, 0.78)' : 'rgba(225, 29, 72, 0.85)'} />
        </svg>
        <div
          className="flex-1 w-[1px]"
          style={{
            backgroundColor: isDark ? 'rgba(251, 113, 133, 0.48)' : 'rgba(225, 29, 72, 0.58)',
          }}
        />
        <span
          ref={slMeasureLabelRef}
          style={{
            backgroundColor: isDark ? 'rgba(52, 10, 22, 0.88)' : 'rgba(255, 241, 242, 0.94)',
            borderColor: isDark ? 'rgba(251, 113, 133, 0.48)' : 'rgba(225, 29, 72, 0.6)',
            color: isDark ? '#fecdd3' : '#9f1239',
          }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 items-center px-1.5 py-[1px] rounded border font-mono text-[9.5px] font-bold whitespace-nowrap shadow-sm"
        />
        <svg width="7" height="5" viewBox="0 0 7 5" className="shrink-0 -mb-[1px] overflow-visible">
          <path d="M3.5 5 L7 0 L0 0 Z" fill={isDark ? 'rgba(251, 113, 133, 0.78)' : 'rgba(225, 29, 72, 0.85)'} />
        </svg>
      </div>

      {/* Entry Line Right-Edge Live P/L Pill + Direct +TP / +SL / BE Handles */}
      {entryContext && (
        <div
          ref={entryBadgeElRef}
          style={{ top: 0, opacity: 0, willChange: 'transform' }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={(e) => {
            if (!effectiveCompactMobile) return;
            e.stopPropagation();
            setEntryActionsOpenMobile((prev) => !prev);
          }}
          title={
            effectiveCompactMobile
              ? 'Tap Entry pill to show/hide +TP, +SL & BE quick handles'
              : undefined
          }
          className={`pointer-events-auto absolute flex items-center rounded-md font-mono font-bold tracking-tight border whitespace-nowrap select-none ${
            effectiveCompactMobile
              ? 'gap-1 px-1.5 h-[18px] text-[8.5px] cursor-pointer'
              : 'gap-1.5 px-2 h-[24px] text-[10.5px]'
          }`}
        >
          <span ref={entryBadgeTextRef} />

          {/* On Mobile, +TP / +SL / BE expand cleanly when user taps the Entry pill; on PC/Tablet always visible */}
          {(!effectiveCompactMobile || entryActionsOpenMobile) && onStartEntryBracketDrag && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartEntryBracketDrag('tp', e);
              }}
              onClick={(e) => e.stopPropagation()}
              title="Drag up/down from Entry Line to set a new Take Profit directly on the chart"
              className={`rounded bg-emerald-500/25 hover:bg-emerald-500 border border-emerald-400/70 text-emerald-200 hover:text-slate-950 font-black leading-none cursor-ns-resize transition-colors touch-none ${
                effectiveCompactMobile ? 'px-1 py-[1px] text-[8px]' : 'px-1.5 py-0.5 text-[9px]'
              }`}
            >
              +TP
            </button>
          )}

          {(!effectiveCompactMobile || entryActionsOpenMobile) && onStartEntryBracketDrag && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartEntryBracketDrag('sl', e);
              }}
              onClick={(e) => e.stopPropagation()}
              title="Drag up/down from Entry Line to set a new Stop Loss directly on the chart"
              className={`rounded bg-rose-500/25 hover:bg-rose-500 border border-rose-400/70 text-rose-200 hover:text-white font-black leading-none cursor-ns-resize transition-colors touch-none ${
                effectiveCompactMobile ? 'px-1 py-[1px] text-[8px]' : 'px-1.5 py-0.5 text-[9px]'
              }`}
            >
              +SL
            </button>
          )}

          {(!effectiveCompactMobile || entryActionsOpenMobile) && entryInProfit && hasActiveSl && onMoveSlToBreakeven && (
            <button
              type="button"
              disabled={isMovingBreakeven}
              onClick={(e) => {
                e.stopPropagation();
                onMoveSlToBreakeven();
              }}
              title="1-Click Move Stop-Loss to Breakeven (Entry + fee buffer)"
              className={`flex items-center gap-0.5 rounded bg-cyan-500/25 hover:bg-cyan-400 border border-cyan-400/70 text-cyan-200 hover:text-slate-950 font-black leading-none cursor-pointer transition-colors disabled:opacity-50 ${
                effectiveCompactMobile ? 'px-1 py-[1px] text-[8px]' : 'px-1.5 py-0.5 text-[9px]'
              }`}
            >
              <ShieldCheck className="w-2.5 h-2.5" />
              <span>BE</span>
            </button>
          )}
        </div>
      )}

      {/* Interactive SL, TP, and Pending Limit Order Pills (Binance Click-to-Unlock -> Move/Edit -> Click-to-Lock) */}
      {orderSpecs.map((spec) => {
        const isUnlocked = unlockedOrderId === spec.order.id;
        const isEditing = editingOrderId === spec.order.id;
        const isCancelling = cancellingOrderId === spec.order.id;
        const canDragNow =
          prefs.interactionMode === 'direct_drag' ||
          (prefs.interactionMode === 'click_unlock' && isUnlocked);
        const showActions =
          prefs.interactionMode === 'direct_drag' || isUnlocked;

        return (
          <div
            key={spec.id}
            ref={(node) => {
              if (node) badgeElementsRef.current.set(spec.id, node);
              else badgeElementsRef.current.delete(spec.id);
            }}
            style={{ top: 0, opacity: 0, willChange: 'transform' }}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (isEditing) return;
              if (Date.now() < justDraggedUntilRef.current) return;
              if (prefs.interactionMode === 'click_unlock') {
                onUnlockedOrderChange(isUnlocked ? null : spec.order.id);
              }
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (prefs.interactionMode === 'locked') return;
              if (prefs.interactionMode === 'click_unlock' && !isUnlocked) {
                onUnlockedOrderChange(spec.order.id);
              }
              setEditingOrderId(spec.order.id);
              setEditingPriceInput(formatShortPrice(spec.price));
            }}
            title={
              prefs.interactionMode === 'click_unlock'
                ? isUnlocked
                  ? 'Unlocked: Drag handle to move, click price to type exact value, click lock icon to lock'
                  : 'Binance Mode: Click pill to UNLOCK & drag/edit price (Double-click to type price)'
                : prefs.interactionMode === 'locked'
                  ? 'Lines Locked (switch mode in bottom-left bar to edit)'
                  : 'Drag to move, double-click to type exact price'
            }
            className={`pointer-events-auto absolute flex items-center rounded-md font-mono font-bold tracking-tight border whitespace-nowrap select-none transition-shadow ${
              effectiveCompactMobile
                ? 'gap-0.5 px-1 h-[18px] text-[8.5px]'
                : 'gap-1 px-1.5 h-[24px] text-[10.5px]'
            } ${
              prefs.interactionMode === 'locked'
                ? 'cursor-not-allowed'
                : canDragNow
                  ? 'cursor-pointer touch-none'
                  : 'cursor-pointer'
            }`}
          >
            {/* Lock / Unlock Indicator Button */}
            {prefs.interactionMode === 'click_unlock' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isUnlocked) {
                    setEditingOrderId(null);
                    onUnlockedOrderChange(null);
                  } else {
                    onUnlockedOrderChange(spec.order.id);
                  }
                }}
                className={`p-0.5 rounded transition-colors cursor-pointer ${
                  isUnlocked
                    ? 'bg-cyan-400/25 text-cyan-200 hover:bg-cyan-400/40'
                    : 'opacity-70 hover:opacity-100'
                }`}
                title={isUnlocked ? 'Click to Lock line' : 'Click to Unlock & modify line'}
              >
                {isUnlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-2.5 h-2.5" />}
              </button>
            )}

            {/* Drag Handle (when unlocked or direct-drag mode) */}
            {canDragNow && onStartPillDrag && !isEditing && (
              <span
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  justDraggedUntilRef.current = Date.now() + 350;
                  onStartPillDrag(
                    spec.order,
                    e.clientX,
                    e.clientY,
                    e.pointerType === 'touch'
                  );
                }}
                onClick={(e) => e.stopPropagation()}
                title="Drag up or down to move price (Hold Shift = Candle Wick Snap, Alt = Wall Snap)"
                className="flex items-center px-0.5 py-0.5 -mx-0.5 rounded bg-white/10 hover:bg-white/25 cursor-ns-resize touch-none"
              >
                <GripVertical className="w-3 h-3" />
              </span>
            )}

            {/* Main Label + Projected P/L */}
            <span
              ref={(node) => {
                if (node) badgeTextElementsRef.current.set(spec.id, node);
                else badgeTextElementsRef.current.delete(spec.id);
              }}
              onPointerDown={(e) => {
                // Allow dragging directly from unlocked pill body (touch & mouse friendly!)
                if (!canDragNow || isEditing || !onStartPillDrag) return;
                const startY = e.clientY;
                const startX = e.clientX;
                const isTouch = e.pointerType === 'touch';
                let moved = false;
                const handleMove = (mv: PointerEvent) => {
                  if (Math.abs(mv.clientY - startY) >= 4) {
                    moved = true;
                    justDraggedUntilRef.current = Date.now() + 350;
                    window.removeEventListener('pointermove', handleMove);
                    window.removeEventListener('pointerup', handleUp);
                    onStartPillDrag(spec.order, startX, mv.clientY, isTouch);
                  }
                };
                const handleUp = () => {
                  window.removeEventListener('pointermove', handleMove);
                  window.removeEventListener('pointerup', handleUp);
                  if (moved) {
                    justDraggedUntilRef.current = Date.now() + 350;
                  }
                };
                window.addEventListener('pointermove', handleMove, { passive: true });
                window.addEventListener('pointerup', handleUp);
              }}
              className={canDragNow && !isEditing ? 'cursor-ns-resize' : ''}
            >
              {spec.text}
            </span>

            {/* Inline Editable Price Chip */}
            {isEditing ? (
              <span
                className="flex items-center gap-0.5"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <input
                  type="number"
                  step="any"
                  autoFocus
                  value={editingPriceInput}
                  onChange={(e) => setEditingPriceInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitInlinePriceEdit(spec.order);
                    if (e.key === 'Escape') setEditingOrderId(null);
                  }}
                  className="w-[74px] px-1 py-0 rounded bg-slate-950 text-white border border-cyan-400 text-[10px] font-mono font-bold focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => commitInlinePriceEdit(spec.order)}
                  className="p-0.5 rounded bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                  title="Apply new price (Enter)"
                >
                  <Check className="w-2.5 h-2.5" />
                </button>
              </span>
            ) : (
              showActions && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingOrderId(spec.order.id);
                    setEditingPriceInput(formatShortPrice(spec.price));
                  }}
                  title="Click to type an exact price"
                  className="px-1 py-0.2 rounded bg-black/30 hover:bg-black/50 border border-white/15 text-[9.5px] font-mono opacity-90 hover:opacity-100 cursor-text"
                >
                  @{formatPrice ? formatPrice(spec.price) : formatShortPrice(spec.price)}
                </button>
              )
            )}

            {/* Live Distance from Current Market Price */}
            <span
              ref={(node) => {
                if (node) badgeDistElementsRef.current.set(spec.id, node);
                else badgeDistElementsRef.current.delete(spec.id);
              }}
              className="text-[9.5px] opacity-85"
            />

            {/* Snap Source Badge during Drag (Wall / Wick) */}
            <span
              ref={(node) => {
                if (node) badgeSnapElementsRef.current.set(spec.id, node);
                else badgeSnapElementsRef.current.delete(spec.id);
              }}
              style={{ display: 'none' }}
              className="items-center px-1 py-0.2 rounded bg-amber-500/30 border border-amber-300/70 text-amber-100 text-[9px] font-black"
            />

            {/* Futures Liquidation Danger Warning */}
            <span
              ref={(node) => {
                if (node) badgeWarnElementsRef.current.set(spec.id, node);
                else badgeWarnElementsRef.current.delete(spec.id);
              }}
              style={{ display: spec.beyondLiq ? 'inline-flex' : 'none' }}
              title="WARNING: Stop-Loss is beyond your Futures Liquidation Price!"
              className="items-center px-1 py-0.2 rounded bg-red-600 text-white text-[9px] font-black animate-pulse"
            >
              ⚠️ PAST LIQ
            </span>

            {/* 1-Click Breakeven button on SL Pill when position is in profit */}
            {showActions && spec.kind === 'sl' && entryInProfit && onMoveSlToBreakeven && (
              <button
                type="button"
                disabled={isMovingBreakeven}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveSlToBreakeven();
                }}
                title="1-Click Move SL to Breakeven"
                className="px-1 py-0.2 rounded bg-cyan-500/25 hover:bg-cyan-400 border border-cyan-400/70 text-cyan-200 hover:text-slate-950 text-[9px] font-black leading-none cursor-pointer transition-colors disabled:opacity-50"
              >
                BE
              </button>
            )}

            {/* 1-Click Cancel Button */}
            {showActions && onCancelOrder && (
              <button
                type="button"
                disabled={isCancelling}
                onClick={(e) => {
                  e.stopPropagation();
                  onCancelOrder(spec.order);
                }}
                title={`Cancel ${spec.kind.toUpperCase()} order immediately`}
                className="p-0.5 rounded bg-rose-500/25 hover:bg-rose-500 border border-rose-400/60 text-rose-200 hover:text-white leading-none cursor-pointer transition-colors disabled:opacity-50"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        );
      })}

      {/* Pre-Trade Draggable Draft Preview Pills (Synced Two-Way with ManualTradeModal) */}
      {draftPillSpecs.map((d) => {
        const isDraggingThis = activeDraftDrag?.kind === d.kind;
        return (
          <div
            key={d.key}
            ref={(node) => {
              if (node) draftBadgeElementsRef.current.set(d.key, node);
              else draftBadgeElementsRef.current.delete(d.key);
            }}
            style={{ top: 0, opacity: 0, willChange: 'transform' }}
            onPointerDown={(e) => startDraftPillDrag(d.kind, e)}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            title="Pre-Trade Draft Preview — drag up/down to adjust Manual Trade Modal in real time (Shift = Candle Wick Snap)"
            className={`pointer-events-auto absolute flex items-center rounded-md font-mono font-bold tracking-tight border whitespace-nowrap select-none touch-none ${
              effectiveCompactMobile
                ? 'gap-0.5 px-1 h-[18px] text-[8.5px]'
                : 'gap-1 px-1.5 h-[22px] text-[10px]'
            } ${
              prefs.interactionMode === 'locked' ? 'cursor-not-allowed' : 'cursor-ns-resize'
            }`}
          >
            <GripVertical className="w-2.5 h-2.5 opacity-80" />
            <span className="font-black">{d.label}</span>
            <span className="opacity-90">· {d.subLabel}</span>
            {isDraggingThis && activeDraftDrag?.snapLabel && (
              <span className="px-1 rounded bg-amber-500/35 border border-amber-300/70 text-amber-100 text-[8.5px] font-black">
                {activeDraftDrag.snapLabel}
              </span>
            )}
          </div>
        );
      })}

      {/* Compact Floating Pro Chart Line Control Bar */}
      <ChartBracketControlBar
        prefs={prefs}
        onUpdatePrefs={onUpdatePrefs}
        isDark={isDark}
        unlockedCount={unlockedOrderId ? 1 : 0}
        hasDraftPreview={Boolean(draftState && draftState.active && (draftState.tpEnabled || draftState.slEnabled))}
        isCompactMobile={effectiveCompactMobile}
        mobileTopOffset={mobileControlTopOffset}
        mobileLeftOffset={mobileControlLeftOffset}
      />
    </div>
  );
});
