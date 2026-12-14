import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LineStyle, type ISeriesApi } from 'lightweight-charts';
import { toast } from 'react-hot-toast';
import { manualTradeService, type FastPositionResponse } from '@/services/manualTradeService';
import type { OpenLimitOrder } from '@/hooks/useOpenOrders';
import type { DragPnlPreview } from '@/components/features/market/TradePositionOverlay';
import {
    type ChartTpSlPreferences,
    loadChartTpSlPreferences,
    saveChartTpSlPreferences,
    resolveSmartBracketSnap,
    isSlBeyondLiquidation,
    computeMirroredTpFromSl,
} from '@/utils/chartBracketSnap';
import { computeTradePnl, formatCompactPnl, resolveEffectiveEntryContext, resolveOrderEntryContext } from '@/utils/positionPnl';
import type { OrderbookWall } from '@/utils/liquidityWallMagnet';
import { formatDisplayPrice } from '../orderFlowHelpers';

export interface PendingOrderModification {
    orderId: string;
        targetOrder: OpenLimitOrder;
        newPrice: number;
        originalPrice: number;
        livePrice: number;
        symbol: string;
        isSL: boolean;
        modeName: string;
        side: 'buy' | 'sell';
        amount: number;
    }

export interface UseChartOrderDragParams {
    symbol: string;
    exchange: string;
    walls: { price: number; type: 'buy' | 'sell'; size?: number }[];
    currentPrice: number;
    openOrders: OpenLimitOrder[];
    activePosition: FastPositionResponse | null;
    selectedApiKeyId: string | null;
    candlesReadyTick: number;
    chartRef: React.MutableRefObject<any>;
    chartContainerRef: React.MutableRefObject<HTMLDivElement | null>;
    candlestickSeriesRef: React.MutableRefObject<ISeriesApi<'Candlestick'> | null>;
    wallLinesRef: React.MutableRefObject<Map<string, any>>;
    allCandlesRef: React.MutableRefObject<any[]>;
    smcDataRef: React.MutableRefObject<{ walls: any[]; cvdData: any[]; footprintData: any[]; currentPrice: number }>;
}

export function useChartOrderDrag({
    symbol,
    exchange,
    walls,
    currentPrice,
    openOrders,
    activePosition,
    selectedApiKeyId,
    candlesReadyTick,
    chartRef,
    chartContainerRef,
    candlestickSeriesRef,
    wallLinesRef,
    allCandlesRef,
    smcDataRef,
}: UseChartOrderDragParams) {
    // ── Drag & Drop Open Orders Logic & Confirmation Modal ──
    

    const formatOrderLabel = (order: OpenLimitOrder, price: number) => {
        const isBuy = order.side === 'buy';
        if (order.isSoftwareSL) {
            const modeName = order.mode ? order.mode.toUpperCase() : 'SL';
            const typeName = order.type ? order.type.toUpperCase() : '';
            const isTrailingChase = modeName === 'TRAILING_CHASE' || typeName === 'TRAILING_CHASE';
            const formattedMode = isTrailingChase ? 'TRAILING CHASE' : (modeName === 'SMART_CHASE' ? 'SMART CHASE' : (modeName === 'TRAILING' ? 'TRAILING' : (modeName === 'STOP' ? 'FIXED' : modeName)));
            const slAmt = order.remaining > 0 ? order.remaining : order.amount;
            const amtText = slAmt > 0 ? ` ${slAmt >= 1 ? slAmt.toFixed(2) : slAmt.toFixed(4)}` : '';
            return `🛑 ${formattedMode} SL${amtText} (${price < 1 ? price.toFixed(6) : price.toFixed(4)})`;
        }
        if (order.mode === 'TP') {
            const tpAmt = order.remaining > 0 ? order.remaining : order.amount;
            const amtStr = tpAmt >= 1 ? tpAmt.toFixed(2) : tpAmt.toFixed(4);
            return `🎯 TP ${isBuy ? '▲ BUY' : '▼ SELL'} ${amtStr} (${price < 1 ? price.toFixed(6) : price.toFixed(4)})`;
        }
        if (order.isIceberg) {
            const sliceText = order.icebergQty ? `${order.icebergQty.toFixed(2)}/` : '';
            return `🧊 ${isBuy ? '▲ BUY' : '▼ SELL'} [ICEBERG: ${sliceText}${order.amount.toFixed(2)}]`;
        }
        return `${isBuy ? '▲ BUY' : '▼ SELL'} ${order.remaining > 0 ? order.remaining.toFixed(4) : order.amount.toFixed(4)}`;
    };

    const [isModifyingOrder, setIsModifyingOrder] = useState<boolean>(false);
    const [pendingModification, setPendingModification] = useState<PendingOrderModification | null>(null);
    const pendingModificationRef = useRef<PendingOrderModification | null>(null);
    const [optimisticModOverlay, setOptimisticModOverlay] = useState<{
        orderId: string;
        oldOrderId?: string;
        newPrice: number;
        oldPrice: number;
        isInFlight?: boolean;
    } | null>(null);
    const recentlyModifiedOrdersRef = useRef<
        Map<string, { price: number; stalePrices: number[]; expiresAt: number }>
    >(new Map());
    const [orderLineSyncTick, setOrderLineSyncTick] = useState<number>(0);
    const [chartTpSlPrefs, setChartTpSlPrefs] = useState<ChartTpSlPreferences>(() => loadChartTpSlPreferences());
    const chartTpSlPrefsRef = useRef<ChartTpSlPreferences>(chartTpSlPrefs);
    useEffect(() => {
        chartTpSlPrefsRef.current = chartTpSlPrefs;
    }, [chartTpSlPrefs]);

    const handleUpdateChartTpSlPrefs = useCallback((patch: Partial<ChartTpSlPreferences>) => {
        setChartTpSlPrefs((prev) => {
            const next = { ...prev, ...patch };
            chartTpSlPrefsRef.current = next;
            saveChartTpSlPreferences(next);
            if (typeof patch.fastScalperMode === 'boolean') {
                setDontAskDragConfirm(patch.fastScalperMode);
                dontAskDragConfirmRef.current = patch.fastScalperMode;
            }
            if (patch.interactionMode && patch.interactionMode !== 'click_unlock') {
                setUnlockedOrderId(null);
            }
            return next;
        });
    }, []);

    useEffect(() => {
        const syncPrefs = (e: Event) => {
            const detail = (e as CustomEvent<ChartTpSlPreferences>).detail;
            if (detail) {
                setChartTpSlPrefs(detail);
                chartTpSlPrefsRef.current = detail;
                setDontAskDragConfirm(Boolean(detail.fastScalperMode));
                dontAskDragConfirmRef.current = Boolean(detail.fastScalperMode);
            }
        };
        window.addEventListener('cosmoChartTpSlPrefsChanged', syncPrefs);
        return () => window.removeEventListener('cosmoChartTpSlPrefsChanged', syncPrefs);
    }, []);

    const [unlockedOrderId, setUnlockedOrderId] = useState<string | null>(null);
    const unlockedOrderIdRef = useRef<string | null>(null);
    useEffect(() => {
        unlockedOrderIdRef.current = unlockedOrderId;
    }, [unlockedOrderId]);

    const [isMovingBreakeven, setIsMovingBreakeven] = useState<boolean>(false);
    const [cancellingChartOrderId, setCancellingChartOrderId] = useState<string | null>(null);
    const startPillDragRef = useRef<
        ((order: OpenLimitOrder, clientX: number, clientY: number, isTouch: boolean) => void) | null
    >(null);
    const wallsLiveRef = useRef<OrderbookWall[]>(walls || []);
    useEffect(() => {
        wallsLiveRef.current = (walls && walls.length > 0 ? walls : smcDataRef.current?.walls) || [];
    }, [walls]);

    const [dontAskDragConfirm, setDontAskDragConfirm] = useState<boolean>(chartTpSlPrefs.fastScalperMode);
    const dontAskDragConfirmRef = useRef<boolean>(chartTpSlPrefs.fastScalperMode);

    useEffect(() => {
        dontAskDragConfirmRef.current = dontAskDragConfirm;
        if (chartTpSlPrefsRef.current.fastScalperMode !== dontAskDragConfirm) {
            const next = { ...chartTpSlPrefsRef.current, fastScalperMode: dontAskDragConfirm };
            chartTpSlPrefsRef.current = next;
            setChartTpSlPrefs(next);
            saveChartTpSlPreferences(next);
        }
    }, [dontAskDragConfirm]);
    const draggingOrderIdRef = useRef<string | null>(null);
    const ghostLineRef = useRef<any>(null);
    const openOrdersRef = useRef<OpenLimitOrder[]>([]);
    const activePositionRef = useRef<FastPositionResponse | null>(activePosition ?? null);
    const dragPreviewRef = useRef<DragPnlPreview | null>(null);
    const entryBracketDragPreviewRef = useRef<{ type: 'tp' | 'sl'; price: number } | null>(null);
    const dragOverlaySyncRef = useRef<(() => void) | null>(null);
    const isModifyingRef = useRef<boolean>(false);
    const currentPriceRef = useRef<number>(currentPrice);
    
    // Keep a fresh ref to live market price
    useEffect(() => {
        currentPriceRef.current = currentPrice;
    }, [currentPrice]);

    useEffect(() => {
        activePositionRef.current = activePosition ?? null;
    }, [activePosition]);

    // Keep a fresh ref to openOrders so DOM events can access it
    useEffect(() => {
        openOrdersRef.current = openOrders;
    }, [openOrders]);

    // Clear per-symbol optimistic modification locks & unlocked pill state on symbol switch
    useEffect(() => {
        recentlyModifiedOrdersRef.current.clear();
        setOptimisticModOverlay(null);
        setUnlockedOrderId(null);
    }, [symbol]);

    // Once pendingModification is committed in React state, release the imperative drag preview cleanly
    useEffect(() => {
        if (pendingModification) {
            dragPreviewRef.current = null;
        }
    }, [pendingModification]);

    // Safety TTL cleanup for post-confirm optimistic overlay override (e.g. if order fills immediately)
    useEffect(() => {
        if (!optimisticModOverlay || optimisticModOverlay.isInFlight) return;
        const timer = setTimeout(() => {
            setOptimisticModOverlay((cur) =>
                cur && !cur.isInFlight && cur.orderId === optimisticModOverlay.orderId ? null : cur
            );
        }, 5500);
        return () => clearTimeout(timer);
    }, [optimisticModOverlay]);

    // Open Limit Orders — color-coded horizontal price lines
    useEffect(() => {
        if (!candlestickSeriesRef.current) return;

        const now = Date.now();
        const orderKeys = new Set<string>();

        const effectiveEntryCtx = resolveEffectiveEntryContext(activePosition, openOrders, symbol);

        let overlayOrderSettled = false;

        openOrders.forEach(order => {
            if (!order.price || order.price <= 0) return;
            const key = `order-${order.id}`;
            orderKeys.add(key);

            // Guard: If this order is currently being dragged or is pending confirmation, do NOT overwrite its position/styling
            if (draggingOrderIdRef.current === order.id || pendingModificationRef.current?.orderId === order.id) {
                return;
            }

            // Guard against stale parent openOrders prop frames right after drag-modify confirm
            let effectivePrice = order.price;
            const recentMod = recentlyModifiedOrdersRef.current.get(order.id);
            if (recentMod) {
                if (recentMod.expiresAt <= now) {
                    recentlyModifiedOrdersRef.current.delete(order.id);
                } else {
                    const expTol = Math.max(1e-8, Math.abs(recentMod.price) * 0.0001);
                    const matchesAnyStale = recentMod.stalePrices.some(
                        (oldPx) => oldPx > 0 && Math.abs(order.price - oldPx) <= Math.max(1e-8, Math.abs(oldPx) * 0.0001)
                    );
                    if (Math.abs(order.price - recentMod.price) <= expTol) {
                        recentlyModifiedOrdersRef.current.delete(order.id);
                        overlayOrderSettled = true;
                    } else if (matchesAnyStale) {
                        effectivePrice = recentMod.price;
                    } else {
                        recentlyModifiedOrdersRef.current.delete(order.id);
                        overlayOrderSettled = true;
                    }
                }
            } else if (
                optimisticModOverlay &&
                !optimisticModOverlay.isInFlight &&
                optimisticModOverlay.orderId === order.id
            ) {
                const expTol = Math.max(1e-8, Math.abs(optimisticModOverlay.newPrice) * 0.0001);
                if (Math.abs(order.price - optimisticModOverlay.newPrice) <= expTol) {
                    overlayOrderSettled = true;
                }
            }

            const isBuy = order.side === 'buy';
            const modeUpper = String(order.mode || '').toUpperCase();
            const typeUpper = String(order.type || '').toUpperCase();
            const isTrailingOrChase =
                modeUpper === 'TRAILING' ||
                modeUpper === 'SMART_CHASE' ||
                modeUpper === 'TRAILING_CHASE' ||
                typeUpper === 'TRAILING' ||
                typeUpper === 'SMART_CHASE' ||
                typeUpper === 'TRAILING_CHASE';
            const isUnlockedLine = unlockedOrderId === order.id;

            let color = isBuy ? 'rgba(34, 197, 94, 0.85)' : 'rgba(239, 68, 68, 0.85)';
            let style: any = LineStyle.Solid;
            let width = isUnlockedLine ? 2 : 1;

            if (order.isSoftwareSL) {
                color = order.breakevenActivated
                    ? '#10b981'
                    : isTrailingOrChase
                        ? '#f97316'
                        : '#ef4444';
                style = isTrailingOrChase ? LineStyle.Dotted : LineStyle.Solid;
            } else if (order.mode === 'TP') {
                color = '#22c55e';
                style = LineStyle.Dashed;
            } else if (order.isIceberg) {
                color = isBuy ? '#06b6d4' : '#f43f5e';
                style = LineStyle.Solid;
            }

            // TradePositionOverlay now owns interactive Binance-style pills for SL, TP, and Limit orders
            const label = '';

            if (!wallLinesRef.current.has(key)) {
                const line = candlestickSeriesRef.current?.createPriceLine({
                    price: effectivePrice,
                    color,
                    lineWidth: width as any,
                    lineStyle: style as any,
                    axisLabelVisible: true,
                    title: label,
                });
                if (line) wallLinesRef.current.set(key, line);
            } else {
                wallLinesRef.current.get(key)?.applyOptions({
                    price: effectivePrice,
                    title: label,
                    color,
                    lineWidth: width as any,
                    lineStyle: style as any
                });
            }
        });

        if (overlayOrderSettled && optimisticModOverlay && !optimisticModOverlay.isInFlight) {
            setOptimisticModOverlay(null);
        }

        // Cleanup stale order lines
        for (const [key, line] of wallLinesRef.current.entries()) {
            if (key.startsWith('order-')) {
                const orderId = key.replace('order-', '').replace('-modifying', '');
                // Do not delete lines that are currently being optimistically modified, just migrated, or actively dragged
                const recentModEntry = recentlyModifiedOrdersRef.current.get(orderId);
                if (
                    draggingOrderIdRef.current === orderId ||
                    pendingModificationRef.current?.orderId === orderId ||
                    (recentModEntry && recentModEntry.expiresAt > now)
                ) {
                    continue;
                }
                // If it's a legacy '-modifying' key or not in active orderKeys, safely remove from chart
                if (key.endsWith('-modifying') || !orderKeys.has(`order-${orderId}`)) {
                    try { candlestickSeriesRef.current?.removePriceLine(line); } catch { /* ignore */ }
                    wallLinesRef.current.delete(key);
                }
            }
        }
    }, [openOrders, activePosition, symbol, orderLineSyncTick, candlesReadyTick, optimisticModOverlay, unlockedOrderId]);

    const getOrderLineVisualStyle = (order: OpenLimitOrder, _price: number) => {
        const isBuy = order.side === 'buy';
        const modeUpper = String(order.mode || '').toUpperCase();
        const typeUpper = String(order.type || '').toUpperCase();
        const isTrailingOrChase =
            modeUpper === 'TRAILING' ||
            modeUpper === 'SMART_CHASE' ||
            modeUpper === 'TRAILING_CHASE' ||
            typeUpper === 'TRAILING' ||
            typeUpper === 'SMART_CHASE' ||
            typeUpper === 'TRAILING_CHASE';

        let color = isBuy ? 'rgba(34, 197, 94, 0.85)' : 'rgba(239, 68, 68, 0.85)';
        let lineStyle: any = LineStyle.Solid;
        if (order.isSoftwareSL) {
            color = order.breakevenActivated
                ? '#10b981'
                : isTrailingOrChase
                    ? '#f97316'
                    : '#ef4444';
            lineStyle = isTrailingOrChase ? LineStyle.Dotted : LineStyle.Solid;
        } else if (order.mode === 'TP') {
            color = '#22c55e';
            lineStyle = LineStyle.Dashed;
        } else if (order.isIceberg) {
            color = isBuy ? '#06b6d4' : '#f43f5e';
        }
        return {
            color,
            lineStyle,
            label: '',
        };
    };

    const migrateOrderPriceLine = (oldOrderId: string, newOrderId: string, activeLine: any) => {
        if (!oldOrderId || !newOrderId || oldOrderId === newOrderId) return;
        const oldKey = `order-${oldOrderId}`;
        const newKey = `order-${newOrderId}`;
        const collidingLine = wallLinesRef.current.get(newKey);
        if (collidingLine && collidingLine !== activeLine) {
            try { candlestickSeriesRef.current?.removePriceLine(collidingLine); } catch { /* ignore */ }
            wallLinesRef.current.delete(newKey);
        }
        wallLinesRef.current.delete(oldKey);
        if (activeLine) {
            wallLinesRef.current.set(newKey, activeLine);
        }
    };

    const executeOrderModification = async (mod: PendingOrderModification) => {
        if (!selectedApiKeyId) return;
        setIsModifyingOrder(true);
        isModifyingRef.current = true;
        pendingModificationRef.current = mod;
        const oldId = String(mod.orderId);
        const key = `order-${oldId}`;
        const line = wallLinesRef.current.get(key);
        setOptimisticModOverlay({
            orderId: oldId,
            oldOrderId: oldId,
            newPrice: mod.newPrice,
            oldPrice: mod.originalPrice,
            isInFlight: true,
        });

        try {
            let resolvedOrderId = oldId;
            let resolvedPrice = mod.newPrice;

            if (mod.isSL) {
                const res = await manualTradeService.updateSoftwareSL(
                    parseInt(selectedApiKeyId),
                    mod.orderId,
                    {
                        symbol: mod.symbol,
                        side: mod.targetOrder.side,
                        new_price: mod.newPrice,
                        amount: mod.targetOrder.amount
                    }
                );
                resolvedOrderId = res?.id ? String(res.id) : (res?.sl_id ? String(res.sl_id) : oldId);
                const backendPx = Number(res?.price || res?.new_price || 0);
                if (Number.isFinite(backendPx) && backendPx > 0) {
                    resolvedPrice = backendPx;
                }
                const prevModEntry = recentlyModifiedOrdersRef.current.get(oldId) || recentlyModifiedOrdersRef.current.get(resolvedOrderId);
                const staleSet = new Set<number>(prevModEntry?.stalePrices || []);
                if (mod.originalPrice > 0) staleSet.add(mod.originalPrice);
                if (prevModEntry?.price && prevModEntry.price > 0 && Math.abs(prevModEntry.price - resolvedPrice) > Math.max(1e-8, resolvedPrice * 0.0001)) {
                    staleSet.add(prevModEntry.price);
                }
                if (oldId !== resolvedOrderId) {
                    recentlyModifiedOrdersRef.current.delete(oldId);
                }
                recentlyModifiedOrdersRef.current.set(resolvedOrderId, {
                    price: resolvedPrice,
                    stalePrices: Array.from(staleSet),
                    expiresAt: Date.now() + 5500,
                });
                setOptimisticModOverlay({
                    orderId: resolvedOrderId,
                    oldOrderId: oldId,
                    newPrice: resolvedPrice,
                    oldPrice: mod.originalPrice,
                    isInFlight: false,
                });
                migrateOrderPriceLine(oldId, resolvedOrderId, line);
                const speedText = res?.execution_speed_ms !== undefined ? ` (${res.execution_speed_ms}ms ⚡)` : '';
                window.dispatchEvent(new CustomEvent('optimisticSwapOpenOrder', {
                    detail: {
                        oldOrderId: oldId,
                        newOrderId: resolvedOrderId,
                        oldPrice: mod.originalPrice,
                        newPrice: resolvedPrice,
                        apiKeyId: selectedApiKeyId,
                        symbol: mod.symbol,
                    }
                }));
                toast.success(`🎯 ${mod.modeName} Stop-Loss updated to ${resolvedPrice < 1 ? resolvedPrice.toFixed(6) : resolvedPrice.toFixed(4)}${speedText}`);
            } else {
                const editAmount = mod.targetOrder.remaining > 0 ? mod.targetOrder.remaining : mod.targetOrder.amount;
                const res = await manualTradeService.editOrder(
                    parseInt(selectedApiKeyId),
                    mod.orderId,
                    {
                        symbol: mod.symbol,
                        side: mod.targetOrder.side,
                        amount: editAmount,
                        new_price: mod.newPrice
                    }
                );
                resolvedOrderId = res?.id ? String(res.id) : oldId;
                const backendPx = Number(res?.price || 0);
                if (Number.isFinite(backendPx) && backendPx > 0) {
                    resolvedPrice = backendPx;
                }
                const prevModEntry = recentlyModifiedOrdersRef.current.get(oldId) || recentlyModifiedOrdersRef.current.get(resolvedOrderId);
                const staleSet = new Set<number>(prevModEntry?.stalePrices || []);
                if (mod.originalPrice > 0) staleSet.add(mod.originalPrice);
                if (prevModEntry?.price && prevModEntry.price > 0 && Math.abs(prevModEntry.price - resolvedPrice) > Math.max(1e-8, resolvedPrice * 0.0001)) {
                    staleSet.add(prevModEntry.price);
                }
                if (oldId !== resolvedOrderId) {
                    recentlyModifiedOrdersRef.current.delete(oldId);
                }
                recentlyModifiedOrdersRef.current.set(resolvedOrderId, {
                    price: resolvedPrice,
                    stalePrices: Array.from(staleSet),
                    expiresAt: Date.now() + 5500,
                });
                setOptimisticModOverlay({
                    orderId: resolvedOrderId,
                    oldOrderId: oldId,
                    newPrice: resolvedPrice,
                    oldPrice: mod.originalPrice,
                    isInFlight: false,
                });
                migrateOrderPriceLine(oldId, resolvedOrderId, line);
                window.dispatchEvent(new CustomEvent('optimisticSwapOpenOrder', {
                    detail: {
                        oldOrderId: oldId,
                        newOrderId: resolvedOrderId,
                        oldPrice: mod.originalPrice,
                        newPrice: resolvedPrice,
                        apiKeyId: selectedApiKeyId,
                        symbol: mod.symbol,
                    }
                }));
                const speedText = res?.execution_speed_ms ? ` (${res.execution_speed_ms}ms ⚡)` : '';
                toast.success(`Order price updated to ${resolvedPrice < 1 ? resolvedPrice.toFixed(6) : resolvedPrice.toFixed(4)}${speedText}`);
            }

            const updatedOrderSnap: OpenLimitOrder = {
                ...mod.targetOrder,
                id: resolvedOrderId,
                price: resolvedPrice,
            };
            const { color, lineStyle, label } = getOrderLineVisualStyle(updatedOrderSnap, resolvedPrice);
            line?.applyOptions({
                price: resolvedPrice,
                title: label,
                color,
                lineWidth: unlockedOrderIdRef.current === resolvedOrderId ? 2 : 1,
                lineStyle
            });

            // Auto-Mirror TP when R:R Lock is active and user adjusted SL
            const rrLock = chartTpSlPrefsRef.current.rrLockRatio;
            if (mod.isSL && rrLock && rrLock > 0) {
                const effEntry = resolveEffectiveEntryContext(activePositionRef.current, openOrdersRef.current, mod.symbol);
                const activeTps = openOrdersRef.current.filter((o) => !o.isSoftwareSL && o.mode === 'TP' && o.price > 0);
                if (effEntry && activeTps.length === 1) {
                    const tpOrder = activeTps[0];
                    const mirroredTp = computeMirroredTpFromSl({
                        entryPrice: effEntry.entryPrice,
                        slPrice: resolvedPrice,
                        side: effEntry.side,
                        rrRatio: rrLock,
                    });
                    const liveNow = currentPriceRef.current || currentPrice;
                    const tpValidDir =
                        mirroredTp &&
                        mirroredTp > 0 &&
                        (liveNow <= 0 ||
                            (tpOrder.side === 'sell' ? mirroredTp > liveNow : mirroredTp < liveNow));
                    if (tpValidDir && mirroredTp && Math.abs(mirroredTp - tpOrder.price) > tpOrder.price * 0.0001) {
                        try {
                            const tpAmt = tpOrder.remaining > 0 ? tpOrder.remaining : tpOrder.amount;
                            const tpRes = await manualTradeService.editOrder(
                                parseInt(selectedApiKeyId),
                                tpOrder.id,
                                {
                                    symbol: mod.symbol,
                                    side: tpOrder.side,
                                    amount: tpAmt,
                                    new_price: mirroredTp,
                                }
                            );
                            const newTpId = tpRes?.order?.id ? String(tpRes.order.id) : tpOrder.id;
                            const finalTpPx = Number(tpRes?.order?.price || mirroredTp);
                            window.dispatchEvent(new CustomEvent('optimisticSwapOpenOrder', {
                                detail: {
                                    oldOrderId: tpOrder.id,
                                    newOrderId: newTpId,
                                    oldPrice: tpOrder.price,
                                    newPrice: finalTpPx,
                                    apiKeyId: selectedApiKeyId,
                                    symbol: mod.symbol,
                                }
                            }));
                            toast.success(`⚖️ R:R 1:${rrLock} mirrored TP → ${finalTpPx < 1 ? finalTpPx.toFixed(6) : finalTpPx.toFixed(4)}`);
                        } catch {
                            // keep primary SL edit intact even if mirror TP fails
                        }
                    }
                }
            }
        } catch (err: any) {
            console.error('Edit order failed', err);
            recentlyModifiedOrdersRef.current.delete(oldId);
            setOptimisticModOverlay(null);
            toast.error('Failed to update: ' + (err.response?.data?.detail || err.message));
            const { color, lineStyle, label } = getOrderLineVisualStyle(mod.targetOrder, mod.originalPrice);
            line?.applyOptions({
                price: mod.originalPrice,
                title: label,
                color,
                lineWidth: unlockedOrderIdRef.current === mod.targetOrder.id ? 2 : 1,
                lineStyle
            });
        } finally {
            dragPreviewRef.current = null;
            pendingModificationRef.current = null;
            setIsModifyingOrder(false);
            isModifyingRef.current = false;
            setPendingModification(null);
            setOrderLineSyncTick(t => t + 1);
        }
    };

    const cancelOrderModification = (mod: PendingOrderModification) => {
        const key = `order-${mod.orderId}`;
        const line = wallLinesRef.current.get(key);

        recentlyModifiedOrdersRef.current.delete(String(mod.orderId));
        setOptimisticModOverlay(null);
        dragPreviewRef.current = null;
        dragOverlaySyncRef.current?.();

        const { color, lineStyle, label } = getOrderLineVisualStyle(mod.targetOrder, mod.originalPrice);
        line?.applyOptions({
            price: mod.originalPrice,
            title: label,
            color,
            lineWidth: unlockedOrderIdRef.current === mod.targetOrder.id ? 2 : 1,
            lineStyle
        });

        pendingModificationRef.current = null;
        setPendingModification(null);
        setOrderLineSyncTick(t => t + 1);
        toast('Modification cancelled', { icon: '↩️' });
    };

    const handleInlinePriceEdit = useCallback((order: OpenLimitOrder, rawNewPrice: number) => {
        if (!selectedApiKeyId || !Number.isFinite(rawNewPrice) || rawNewPrice <= 0) return;
        let newPrice = rawNewPrice;
        const livePrice = currentPriceRef.current || currentPrice;
        const livePriceStr = livePrice < 1 ? livePrice.toFixed(6) : livePrice.toFixed(4);
        const isTpOrder = order.mode?.toUpperCase() === 'TP';

        if (livePrice > 0) {
            if (order.isSoftwareSL) {
                if (order.side === 'sell' && newPrice >= livePrice) {
                    toast.error(`⚠️ Long Stop-Loss must be below market (${livePriceStr})`);
                    return;
                }
                if (order.side === 'buy' && newPrice <= livePrice) {
                    toast.error(`⚠️ Short Stop-Loss must be above market (${livePriceStr})`);
                    return;
                }
                if (isSlBeyondLiquidation({
                    slPrice: newPrice,
                    liquidationPrice: activePositionRef.current?.liquidation_price,
                    positionSide: activePositionRef.current?.side,
                })) {
                    toast('⚠️ Warning: SL is beyond your Futures Liquidation Price!', { icon: '🚨' });
                }
            } else if (isTpOrder) {
                if (order.side === 'sell' && newPrice <= livePrice) {
                    toast.error(`⚠️ Long Take-Profit must be above market (${livePriceStr})`);
                    return;
                }
                if (order.side === 'buy' && newPrice >= livePrice) {
                    toast.error(`⚠️ Short Take-Profit must be below market (${livePriceStr})`);
                    return;
                }
            }
        }

        const modeName = order.mode ? order.mode.toUpperCase() : (order.isSoftwareSL ? 'SL' : 'LIMIT');
        const resolvedAmount = !order.isSoftwareSL && order.remaining > 0 ? order.remaining : order.amount;
        const modData: PendingOrderModification = {
            orderId: order.id,
            targetOrder: order,
            newPrice,
            originalPrice: order.price,
            livePrice,
            symbol,
            isSL: Boolean(order.isSoftwareSL),
            modeName,
            side: order.side,
            amount: resolvedAmount,
        };

        if (chartTpSlPrefsRef.current.fastScalperMode || dontAskDragConfirmRef.current) {
            executeOrderModification(modData);
        } else {
            pendingModificationRef.current = modData;
            setPendingModification(modData);
        }
    }, [selectedApiKeyId, symbol, currentPrice]);

    const handleCancelChartOrder = useCallback(async (order: OpenLimitOrder) => {
        if (!selectedApiKeyId || !order?.id) return;
        setCancellingChartOrderId(order.id);
        const label = order.isSoftwareSL ? 'SL' : order.mode === 'TP' ? 'TP' : `${order.side.toUpperCase()} Limit`;
        const toastId = toast.loading(`Cancelling ${label}...`);
        try {
            window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', {
                detail: { orderId: order.id, apiKeyId: selectedApiKeyId }
            }));
            await manualTradeService.cancelOrder(Number(selectedApiKeyId), order.id, symbol);
            if (unlockedOrderIdRef.current === order.id) {
                setUnlockedOrderId(null);
            }
            toast.success(`${label} cancelled`, { id: toastId });
            window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || err?.message || `Failed to cancel ${label}`, { id: toastId });
            window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        } finally {
            setCancellingChartOrderId(null);
        }
    }, [selectedApiKeyId, symbol]);

    const handleMoveChartSlToBreakeven = useCallback(async () => {
        if (!selectedApiKeyId || isMovingBreakeven) return;
        setIsMovingBreakeven(true);
        const toastId = toast.loading('Moving SL to Breakeven...');
        try {
            const entryCtx = resolveEffectiveEntryContext(activePositionRef.current, openOrdersRef.current, symbol);
            const res = await manualTradeService.moveSlToBreakeven(
                Number(selectedApiKeyId),
                symbol,
                0.05,
                entryCtx?.entryPrice || 0
            );
            const bePx = Number(res?.new_sl_price || res?.price || 0);
            toast.success(
                bePx > 0
                    ? `🛡️ SL moved to Breakeven (${bePx < 1 ? bePx.toFixed(6) : bePx.toFixed(4)})`
                    : (res?.message || '🛡️ SL moved to Breakeven'),
                { id: toastId }
            );
            window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || err?.message || 'Breakeven failed', { id: toastId });
        } finally {
            setIsMovingBreakeven(false);
        }
    }, [selectedApiKeyId, symbol, isMovingBreakeven]);

    const handleStartEntryBracketDrag = useCallback((type: 'tp' | 'sl', e: React.PointerEvent<HTMLElement>) => {
        if (!selectedApiKeyId || !candlestickSeriesRef.current || !chartContainerRef.current) return;
        e.preventDefault();
        e.stopPropagation();

        const container = chartContainerRef.current;
        const series = candlestickSeriesRef.current;
        const entryCtx = resolveEffectiveEntryContext(activePositionRef.current, openOrdersRef.current, symbol);
        if (!entryCtx) return;

        let localGhost: any = null;
        let lastPrice = entryCtx.entryPrice;
        let aborted = false;

        chartRef.current?.applyOptions({ handleScroll: false, handleScale: false });

        const updateAt = (clientY: number, shiftKey: boolean, altKey: boolean) => {
            const rect = container.getBoundingClientRect();
            const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
            const raw = series.coordinateToPrice(y as any);
            const num = typeof raw === 'number' ? raw : Number(raw);
            if (!Number.isFinite(num) || num <= 0) return;

            const snap = resolveSmartBracketSnap({
                rawPrice: num,
                dragType: type,
                currentPrice: currentPriceRef.current || currentPrice || entryCtx.entryPrice,
                walls: wallsLiveRef.current,
                candles: allCandlesRef.current,
                wallSnapEnabled: chartTpSlPrefsRef.current.wallSnapEnabled,
                shiftKey,
                altKey,
            });
            lastPrice = snap.price;
            entryBracketDragPreviewRef.current = { type, price: snap.price };
            dragOverlaySyncRef.current?.();
            const pxStr = snap.price < 1 ? snap.price.toFixed(6) : snap.price.toFixed(4);
            const pastLiq = type === 'sl' && isSlBeyondLiquidation({
                slPrice: snap.price,
                liquidationPrice: activePositionRef.current?.liquidation_price,
                positionSide: entryCtx.side,
            });
            const pnl = computeTradePnl({
                entryPrice: entryCtx.entryPrice,
                targetPrice: snap.price,
                amount: entryCtx.amount,
                side: entryCtx.side,
                isInverse: entryCtx.isInverse,
                contracts: entryCtx.contracts,
                contractSize: entryCtx.contractSize,
            });
            const pnlStr = pnl ? ` · ${formatCompactPnl(pnl.pnlUsd, pnl.pnlPct)}` : '';
            const snapStr = snap.snapLabel ? ` [${snap.snapLabel}]` : '';
            const liqStr = pastLiq ? ' ⚠️ PAST LIQ' : '';
            const title = `${type === 'tp' ? '🎯 DROP TP' : '🛡️ DROP SL'} (${pxStr})${pnlStr}${snapStr}${liqStr}`;
            const color = pastLiq ? '#ef4444' : type === 'tp' ? '#22c55e' : '#ef4444';

            if (!localGhost) {
                localGhost = series.createPriceLine({
                    price: snap.price,
                    color,
                    lineWidth: 2,
                    lineStyle: type === 'tp' ? LineStyle.Dashed : LineStyle.Solid,
                    axisLabelVisible: true,
                    title,
                });
            } else {
                localGhost.applyOptions({ price: snap.price, color, title });
            }
        };

        const cleanup = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('keydown', onKey);
            entryBracketDragPreviewRef.current = null;
            dragOverlaySyncRef.current?.();
            if (localGhost) {
                try { series.removePriceLine(localGhost); } catch {}
                localGhost = null;
            }
            chartRef.current?.applyOptions({
                handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
                handleScale: { axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true }, mouseWheel: true, pinch: true },
            });
        };

        const onMove = (ev: PointerEvent) => updateAt(ev.clientY, ev.shiftKey, ev.altKey);
        const onCancel = () => {
            aborted = true;
            cleanup();
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') {
                aborted = true;
                cleanup();
                toast('Cancelled drag', { icon: '↩️' });
            }
        };
        const onUp = async (ev: PointerEvent) => {
            const rect = container.getBoundingClientRect();
            const inChart =
                ev.clientX >= rect.left &&
                ev.clientX <= rect.right &&
                ev.clientY >= rect.top &&
                ev.clientY <= rect.bottom;
            if (inChart) {
                updateAt(ev.clientY, ev.shiftKey, ev.altKey);
            }
            cleanup();
            if (aborted || !inChart || !lastPrice || lastPrice <= 0) {
                if (!aborted && !inChart) {
                    toast('Drag cancelled (released outside chart)', { icon: '↩️' });
                }
                return;
            }

            const livePx = currentPriceRef.current || currentPrice || 0;
            const livePxStr = livePx < 1 ? livePx.toFixed(6) : livePx.toFixed(4);
            if (livePx > 0) {
                if (type === 'tp') {
                    if (entryCtx.side === 'long' && lastPrice <= livePx) {
                        toast.error(`⚠️ Long Take-Profit must be placed above market (${livePxStr})`);
                        return;
                    }
                    if (entryCtx.side === 'short' && lastPrice >= livePx) {
                        toast.error(`⚠️ Short Take-Profit must be placed below market (${livePxStr})`);
                        return;
                    }
                } else if (type === 'sl') {
                    if (entryCtx.side === 'long' && lastPrice >= livePx) {
                        toast.error(`⚠️ Long Stop-Loss must be placed below market (${livePxStr})`);
                        return;
                    }
                    if (entryCtx.side === 'short' && lastPrice <= livePx) {
                        toast.error(`⚠️ Short Stop-Loss must be placed above market (${livePxStr})`);
                        return;
                    }
                    if (isSlBeyondLiquidation({
                        slPrice: lastPrice,
                        liquidationPrice: activePositionRef.current?.liquidation_price,
                        positionSide: entryCtx.side,
                    })) {
                        toast('⚠️ Warning: Stop-Loss is beyond your Futures Liquidation Price!', { icon: '🚨' });
                    }
                }
            }

            const isFuturesSym = Boolean(symbol && symbol.includes(':'));
            const posSide = entryCtx.side === 'long' ? 'buy' : 'sell';
            const exitSide: 'buy' | 'sell' = entryCtx.side === 'long' ? 'sell' : 'buy';
            const amt = entryCtx.isInverse && entryCtx.contracts && entryCtx.contracts > 0
                ? entryCtx.contracts
                : entryCtx.amount;

            // FAST PATH 1 (0ms Visual + ~25-90ms Backend):
            // If an existing SL or a single existing TP already sits on the chart for this position side,
            // immediately move it optimistically and call the fast direct edit/update endpoint instead of
            // waiting 2-3s for placeDragBracket + full open-orders polling!
            const matchingExisting =
                type === 'sl'
                    ? openOrdersRef.current.find((o) => Boolean(o.isSoftwareSL) && o.side === exitSide)
                    : (() => {
                          const tps = openOrdersRef.current.filter(
                              (o) => !o.isSoftwareSL && o.mode === 'TP' && o.side === exitSide
                          );
                          return tps.length === 1 ? tps[0] : undefined;
                      })();

            if (matchingExisting) {
                const modKey = `order-${matchingExisting.id}`;
                const existingLine = wallLinesRef.current.get(modKey);
                if (existingLine) {
                    const { color, lineStyle } = getOrderLineVisualStyle(matchingExisting, lastPrice);
                    existingLine.applyOptions({
                        price: lastPrice,
                        color,
                        lineWidth: 1,
                        lineStyle,
                        title: '',
                    });
                }
                dragPreviewRef.current = {
                    orderId: matchingExisting.id,
                    price: lastPrice,
                    isSL: Boolean(matchingExisting.isSoftwareSL),
                    isTP: matchingExisting.mode === 'TP',
                    side: matchingExisting.side,
                    amount: matchingExisting.remaining > 0 ? matchingExisting.remaining : matchingExisting.amount,
                    entryPrice: matchingExisting.entryPrice || entryCtx.entryPrice,
                };
                dragOverlaySyncRef.current?.();

                const modData: PendingOrderModification = {
                    orderId: matchingExisting.id,
                    targetOrder: matchingExisting,
                    newPrice: lastPrice,
                    originalPrice: matchingExisting.price,
                    livePrice: livePx,
                    symbol,
                    isSL: Boolean(matchingExisting.isSoftwareSL),
                    modeName: matchingExisting.mode ? matchingExisting.mode.toUpperCase() : (matchingExisting.isSoftwareSL ? 'SL' : 'TP'),
                    side: matchingExisting.side,
                    amount: !matchingExisting.isSoftwareSL && matchingExisting.remaining > 0
                        ? matchingExisting.remaining
                        : matchingExisting.amount,
                };
                await executeOrderModification(modData);
                return;
            }

            // FAST PATH 2 (0ms Visual Optimistic Spawn for Brand-New TP/SL):
            // Immediately render the real chart line + pill + arrow gap at 0ms, then swap temp ID -> server ID!
            const optTempId = `opt_entry_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            window.dispatchEvent(new CustomEvent('optimisticAddOpenOrder', {
                detail: {
                    apiKeyId: Number(selectedApiKeyId),
                    symbol,
                    order: {
                        id: optTempId,
                        side: exitSide,
                        price: lastPrice,
                        amount: Number(amt || 0),
                        filled: 0,
                        remaining: Number(amt || 0),
                        isSoftwareSL: type === 'sl',
                        mode: type === 'tp' ? 'TP' : 'SMART_CHASE',
                        type: type === 'sl' ? 'smart_chase' : 'limit',
                        entryPrice: entryCtx.entryPrice,
                    },
                },
            }));

            const toastId = toast.loading(`Placing ${type.toUpperCase()} at ${lastPrice < 1 ? lastPrice.toFixed(6) : lastPrice.toFixed(4)}...`);
            try {
                const res = await manualTradeService.placeDragBracket({
                    apiKeyId: Number(selectedApiKeyId),
                    symbol,
                    bracketType: type,
                    price: lastPrice,
                    amount: amt,
                    isFutures: isFuturesSym,
                    side: posSide,
                    entryPrice: entryCtx.entryPrice,
                });
                const serverId = String(res?.sl_id || res?.order_id || res?.id || '');
                const resolvedPx = Number(res?.price || lastPrice);
                if (serverId) {
                    window.dispatchEvent(new CustomEvent('optimisticAddOpenOrder', {
                        detail: {
                            apiKeyId: Number(selectedApiKeyId),
                            symbol,
                            replaceId: optTempId,
                            order: {
                                id: serverId,
                                side: exitSide,
                                price: resolvedPx,
                                amount: Number(res?.amount || amt || 0),
                                filled: 0,
                                remaining: Number(res?.amount || amt || 0),
                                isSoftwareSL: type === 'sl',
                                mode: type === 'tp' ? 'TP' : 'SMART_CHASE',
                                type: type === 'sl' ? 'smart_chase' : 'limit',
                                entryPrice: entryCtx.entryPrice,
                            },
                        },
                    }));
                }
                if (Array.isArray(res?.replaced_order_ids) && res.replaced_order_ids.length > 0) {
                    window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', {
                        detail: { orderIds: res.replaced_order_ids, apiKeyId: selectedApiKeyId },
                    }));
                }
                const speedTxt = res?.execution_speed_ms ? ` (${res.execution_speed_ms}ms ⚡)` : '';
                toast.success(
                    (res?.message || `✅ ${type.toUpperCase()} placed at ${resolvedPx < 1 ? resolvedPx.toFixed(6) : resolvedPx.toFixed(4)}`) + speedTxt,
                    { id: toastId }
                );
                window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
            } catch (err: any) {
                window.dispatchEvent(new CustomEvent('optimisticRemoveOpenOrder', {
                    detail: { orderId: optTempId, apiKeyId: selectedApiKeyId },
                }));
                toast.error(err?.response?.data?.detail || err?.message || `Failed to place ${type.toUpperCase()}`, { id: toastId });
            }
        };

        updateAt(e.clientY, e.shiftKey, e.altKey);
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('keydown', onKey);
    }, [selectedApiKeyId, symbol, currentPrice]);

    // Keyboard shortcuts for Confirmation Modal (Escape = Cancel, Enter = Confirm)
    useEffect(() => {
        if (!pendingModification) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                cancelOrderModification(pendingModification);
            } else if (e.key === 'Enter' && !isModifyingOrder) {
                executeOrderModification(pendingModification);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [pendingModification, isModifyingOrder]);

    useEffect(() => {
        const container = chartContainerRef.current;
        if (!container || !chartRef.current || !candlestickSeriesRef.current) return;

        let isDown = false;

        const findClosestOrderAtY = (y: number, hitRadiusPx: number): OpenLimitOrder | undefined => {
            const series = candlestickSeriesRef.current;
            if (!series) return undefined;

            const clickedPrice = series.coordinateToPrice(y);
            if (clickedPrice === null || clickedPrice === undefined) return undefined;

            const thresholdPrice1 = series.coordinateToPrice(y - hitRadiusPx);
            const thresholdPrice2 = series.coordinateToPrice(y + hitRadiusPx);
            const fallbackPriceDiff = Math.abs((thresholdPrice1 || 0) - (thresholdPrice2 || 0)) / 2;

            let bestOrder: OpenLimitOrder | undefined;
            let bestDistPx = Infinity;

            const nowTs = Date.now();
            for (const o of openOrdersRef.current) {
                const recentMod = recentlyModifiedOrdersRef.current.get(o.id);
                const hitPrice = recentMod && recentMod.expiresAt > nowTs ? recentMod.price : o.price;
                const orderY = series.priceToCoordinate(hitPrice);
                if (orderY !== null && orderY !== undefined) {
                    const distPx = Math.abs(orderY - y);
                    if (distPx <= hitRadiusPx && distPx < bestDistPx) {
                        bestDistPx = distPx;
                        bestOrder = hitPrice !== o.price ? { ...o, price: hitPrice } : o;
                    }
                } else if (fallbackPriceDiff > 0) {
                    const priceDist = Math.abs(hitPrice - clickedPrice);
                    if (priceDist <= fallbackPriceDiff && priceDist < bestDistPx) {
                        bestDistPx = priceDist;
                        bestOrder = hitPrice !== o.price ? { ...o, price: hitPrice } : o;
                    }
                }
            }
            return bestOrder;
        };

        const computeDragPnlSuffix = (order: OpenLimitOrder | undefined, targetPx: number): string => {
            if (!order || (!order.isSoftwareSL && order.mode !== 'TP') || targetPx <= 0) return '';
            const fallback = resolveEffectiveEntryContext(activePositionRef.current, openOrdersRef.current, symbol);
            const ctx = resolveOrderEntryContext(order, fallback);
            if (!ctx) return '';
            const pnl = computeTradePnl({
                entryPrice: ctx.entryPrice,
                targetPrice: targetPx,
                amount: ctx.amount,
                side: ctx.side,
                isInverse: ctx.isInverse,
                contracts: ctx.contracts,
                contractSize: ctx.contractSize,
            });
            return pnl ? ` | ${formatCompactPnl(pnl.pnlUsd, pnl.pnlPct)}` : '';
        };

        let lastSnappedDragPrice: number | null = null;
        let isPillDragActive = false;

        const beginDragForOrder = (clickedOrder: OpenLimitOrder, isTouch: boolean) => {
            isDown = true;
            draggingOrderIdRef.current = clickedOrder.id;
            lastSnappedDragPrice = clickedOrder.price;

            // Disable chart panning/pinch and page scrolling while dragging the order line
            chartRef.current?.applyOptions({ handleScroll: false, handleScale: false });

            if (!ghostLineRef.current && candlestickSeriesRef.current) {
                const isBuy = clickedOrder.side === 'buy';
                const isSL = Boolean(clickedOrder.isSoftwareSL);
                const isTP = clickedOrder.mode === 'TP';
                const color = isSL ? '#ef4444' : (isTP ? '#22c55e' : (isBuy ? 'rgba(34, 197, 94, 0.85)' : 'rgba(239, 68, 68, 0.85)'));

                ghostLineRef.current = candlestickSeriesRef.current.createPriceLine({
                    price: clickedOrder.price,
                    color,
                    lineWidth: 2,
                    lineStyle: isTP ? LineStyle.Dashed : LineStyle.Solid,
                    axisLabelVisible: true,
                    title: '',
                });

                dragPreviewRef.current = {
                    orderId: clickedOrder.id,
                    price: clickedOrder.price,
                    isSL,
                    isTP,
                    side: clickedOrder.side,
                    amount: clickedOrder.remaining > 0 ? clickedOrder.remaining : clickedOrder.amount,
                    entryPrice: clickedOrder.entryPrice,
                };
                dragOverlaySyncRef.current?.();
            }
            if (!isTouch) container.style.cursor = 'ns-resize';
        };

        const startDragAt = (clientX: number, clientY: number, isTouch: boolean, rawEvent: Event): boolean => {
            if (isModifyingRef.current || pendingModificationRef.current || !selectedApiKeyId) return false;
            const mode = chartTpSlPrefsRef.current.interactionMode;
            if (mode === 'locked') return false;

            const chartRect = container.getBoundingClientRect();
            const x = clientX - chartRect.left;
            const y = clientY - chartRect.top;
            if (x < 0 || x > chartRect.width || y < 0 || y > chartRect.height) return false;

            // Never hijack clicks/touches on the right or left price-axis columns so mouse & 1-finger vertical candle zoom ALWAYS works!
            const rightAxisW = Math.max(54, chartRef.current?.priceScale('right')?.width?.() || 68);
            const leftAxisW = chartRef.current?.priceScale('left')?.width?.() || 0;
            if (x >= chartRect.width - rightAxisW || (leftAxisW > 0 && x <= leftAxisW)) {
                return false;
            }

            const clickedOrder = findClosestOrderAtY(y, isTouch ? 24 : 10);
            if (!clickedOrder) {
                // In Binance click-to-unlock mode, clicking empty chart space cleanly locks the unlocked pill
                if (mode === 'click_unlock' && unlockedOrderIdRef.current) {
                    setUnlockedOrderId(null);
                }
                return false;
            }

            // In Binance click-to-unlock mode, canvas line only drags if that specific order is currently unlocked
            if (mode === 'click_unlock' && unlockedOrderIdRef.current !== clickedOrder.id) {
                return false;
            }

            rawEvent.stopPropagation();
            if (rawEvent.cancelable) {
                rawEvent.preventDefault();
            }
            beginDragForOrder(clickedOrder, isTouch);
            return true;
        };

        const moveDragAt = (
            clientY: number,
            isTouch: boolean,
            rawEvent?: Event,
            shiftKey: boolean = false,
            altKey: boolean = false
        ) => {
            const chartRect = container.getBoundingClientRect();
            const clampedY = Math.max(0, Math.min(chartRect.height, clientY - chartRect.top));
            const rawPointerPrice = candlestickSeriesRef.current?.coordinateToPrice(clampedY);
            if (rawPointerPrice === null || rawPointerPrice === undefined) return;

            if (isDown && draggingOrderIdRef.current && ghostLineRef.current) {
                if (rawEvent) {
                    rawEvent.stopPropagation();
                    if (rawEvent.cancelable) rawEvent.preventDefault();
                }
                const targetOrder = openOrdersRef.current.find(o => o.id === draggingOrderIdRef.current);
                const isSL = Boolean(targetOrder?.isSoftwareSL);
                const isTP = targetOrder?.mode === 'TP';
                const dragType: 'tp' | 'sl' | 'buy' | 'sell' = isSL
                    ? 'sl'
                    : isTP
                        ? 'tp'
                        : (targetOrder?.side === 'buy' ? 'buy' : 'sell');

                const liveWalls = (wallsLiveRef.current && wallsLiveRef.current.length > 0)
                    ? wallsLiveRef.current
                    : (smcDataRef.current?.walls || []);
                const snap = resolveSmartBracketSnap({
                    rawPrice: Number(rawPointerPrice),
                    dragType,
                    currentPrice: currentPriceRef.current || currentPrice || 0,
                    walls: liveWalls,
                    candles: allCandlesRef.current,
                    wallSnapEnabled: chartTpSlPrefsRef.current.wallSnapEnabled,
                    shiftKey,
                    altKey,
                });
                const finalPrice = snap.price;
                lastSnappedDragPrice = finalPrice;

                ghostLineRef.current.applyOptions({
                    price: finalPrice,
                    lineWidth: snap.snapSource ? 2 : 1,
                    lineStyle: snap.snapSource ? LineStyle.Dashed : (isTP ? LineStyle.Dashed : LineStyle.Solid),
                    title: ''
                });
                if (targetOrder) {
                    dragPreviewRef.current = {
                        orderId: targetOrder.id,
                        price: finalPrice,
                        isSL,
                        isTP,
                        side: targetOrder.side,
                        amount: targetOrder.remaining > 0 ? targetOrder.remaining : targetOrder.amount,
                        entryPrice: targetOrder.entryPrice,
                        snapLabel: snap.snapLabel || undefined,
                    };
                    dragOverlaySyncRef.current?.();
                }
                if (!isTouch) container.style.cursor = 'ns-resize';
            } else if (!isDown && !isTouch) {
                const mode = chartTpSlPrefsRef.current.interactionMode;
                if (mode === 'locked') {
                    container.style.cursor = 'crosshair';
                    return;
                }
                const hoverOrder = findClosestOrderAtY(clientY - chartRect.top, 8);
                const canHoverDrag =
                    hoverOrder &&
                    !isModifyingRef.current &&
                    !pendingModificationRef.current &&
                    selectedApiKeyId &&
                    (mode === 'direct_drag' || unlockedOrderIdRef.current === hoverOrder.id);
                container.style.cursor = canHoverDrag ? 'ns-resize' : 'crosshair';
            }
        };

        const restoreChartInteractionOptions = () => {
            chartRef.current?.applyOptions({
                handleScroll: {
                    mouseWheel: true,
                    pressedMouseMove: true,
                    horzTouchDrag: true,
                    vertTouchDrag: true,
                },
                handleScale: {
                    axisPressedMouseMove: { time: true, price: true },
                    axisDoubleClickReset: { time: true, price: true },
                    mouseWheel: true,
                    pinch: true,
                },
            });
        };

        const finishDragAt = async (clientY: number | null) => {
            const clearDragPreview = () => {
                dragPreviewRef.current = null;
                dragOverlaySyncRef.current?.();
            };

            if (!isDown || !draggingOrderIdRef.current || !ghostLineRef.current) {
                if (isDown) {
                    isDown = false;
                    draggingOrderIdRef.current = null;
                    clearDragPreview();
                    restoreChartInteractionOptions();
                }
                return;
            }

            isDown = false;
            restoreChartInteractionOptions();
            container.style.cursor = 'crosshair';

            const chartRect = container.getBoundingClientRect();
            const clampedY = clientY !== null ? Math.max(0, Math.min(chartRect.height, clientY - chartRect.top)) : null;
            const rawCoordPrice = clampedY !== null
                ? (candlestickSeriesRef.current?.coordinateToPrice(clampedY as any) as number | null | undefined)
                : undefined;
            let newPrice = (lastSnappedDragPrice && lastSnappedDragPrice > 0) ? lastSnappedDragPrice : rawCoordPrice;
            lastSnappedDragPrice = null;

            const orderId = draggingOrderIdRef.current;
            const targetOrder = openOrdersRef.current.find(o => o.id === orderId);
            draggingOrderIdRef.current = null;

            try {
                candlestickSeriesRef.current?.removePriceLine(ghostLineRef.current);
                ghostLineRef.current = null;
            } catch (err) {}

            if (!newPrice || newPrice <= 0 || !targetOrder || !selectedApiKeyId) {
                clearDragPreview();
                setOrderLineSyncTick(t => t + 1);
                return;
            }

            const livePrice = currentPriceRef.current || currentPrice;
            const livePriceStr = livePrice < 1 ? livePrice.toFixed(6) : livePrice.toFixed(4);
            const isTpOrder = targetOrder.mode?.toUpperCase() === 'TP';

            // Stop-Loss / Take-Profit Direction Validation vs Regular Limit Order PostOnly Capping
            if (livePrice > 0) {
                if (targetOrder.isSoftwareSL) {
                    // For Long position, SL is SELL side, and trigger price MUST be below current market price
                    if (targetOrder.side === 'sell' && newPrice >= livePrice) {
                        toast.error(`⚠️ Long Stop-Loss must be placed below market price (${livePriceStr})`);
                        clearDragPreview();
                        setOrderLineSyncTick(t => t + 1);
                        return;
                    }
                    // For Short position, SL is BUY side, and trigger price MUST be above current market price
                    if (targetOrder.side === 'buy' && newPrice <= livePrice) {
                        toast.error(`⚠️ Short Stop-Loss must be placed above market price (${livePriceStr})`);
                        clearDragPreview();
                        setOrderLineSyncTick(t => t + 1);
                        return;
                    }
                    if (isSlBeyondLiquidation({
                        slPrice: newPrice,
                        liquidationPrice: activePositionRef.current?.liquidation_price,
                        positionSide: activePositionRef.current?.side,
                    })) {
                        toast('⚠️ Warning: Stop-Loss is beyond your Futures Liquidation Price!', { icon: '🚨' });
                    }
                } else if (isTpOrder) {
                    // For Long TP (SELL exit), target price MUST stay above current market price
                    if (targetOrder.side === 'sell' && newPrice <= livePrice) {
                        toast.error(`⚠️ Long Take-Profit must be placed above market price (${livePriceStr})`);
                        clearDragPreview();
                        setOrderLineSyncTick(t => t + 1);
                        return;
                    }
                    // For Short TP (BUY exit), target price MUST stay below current market price
                    if (targetOrder.side === 'buy' && newPrice >= livePrice) {
                        toast.error(`⚠️ Short Take-Profit must be placed below market price (${livePriceStr})`);
                        clearDragPreview();
                        setOrderLineSyncTick(t => t + 1);
                        return;
                    }
                } else {
                    // Auto-adjust price to prevent PostOnly rejection (Capping at current market price for limit orders)
                    if (targetOrder.side === 'buy' && newPrice > livePrice) {
                        newPrice = livePrice;
                        toast.success('Buy price capped at current market price (PostOnly)');
                    } else if (targetOrder.side === 'sell' && newPrice < livePrice) {
                        newPrice = livePrice;
                        toast.success('Sell price floored at current market price (PostOnly)');
                    }
                }
            }

            // Skip if moved less than a fraction
            if (Math.abs(targetOrder.price - newPrice) < (targetOrder.price * 0.0001)) {
                clearDragPreview();
                setOrderLineSyncTick(t => t + 1);
                return;
            }

            // Pin dragPreviewRef to the exact validated drop price for ALL orders (SL, TP, and Limit)
            // so the interactive overlay pill never snaps back to the old price while confirming / executing.
            dragPreviewRef.current = {
                orderId: targetOrder.id,
                price: Number(newPrice),
                isSL: Boolean(targetOrder.isSoftwareSL),
                isTP: isTpOrder,
                side: targetOrder.side,
                amount: targetOrder.remaining > 0 ? targetOrder.remaining : targetOrder.amount,
                entryPrice: targetOrder.entryPrice,
            };
            dragOverlaySyncRef.current?.();

            const modeName = targetOrder.mode ? targetOrder.mode.toUpperCase() : (targetOrder.isSoftwareSL ? 'SL' : 'LIMIT');
            const resolvedAmount = !targetOrder.isSoftwareSL && targetOrder.remaining > 0
                ? targetOrder.remaining
                : targetOrder.amount;
            const modData: PendingOrderModification = {
                orderId,
                targetOrder,
                newPrice,
                originalPrice: targetOrder.price,
                livePrice,
                symbol,
                isSL: Boolean(targetOrder.isSoftwareSL),
                modeName,
                side: targetOrder.side,
                amount: resolvedAmount
            };

            const key = `order-${orderId}`;
            const existingLine = wallLinesRef.current.get(key);
            if (existingLine) {
                const effEntryCtx = resolveEffectiveEntryContext(activePositionRef.current, openOrdersRef.current, symbol);
                const hasOverlayCard = Boolean(
                    (targetOrder.isSoftwareSL || isTpOrder)
                    && effEntryCtx
                    && resolveOrderEntryContext(targetOrder, effEntryCtx)
                );
                // Keep the exact same line and key in wallLinesRef; update to amber pending state
                existingLine.applyOptions({
                    price: newPrice,
                    title: hasOverlayCard ? '' : `Pending Confirmation (${newPrice < 1 ? newPrice.toFixed(6) : newPrice.toFixed(4)})...`,
                    color: '#f59e0b', // Amber/Orange
                    lineWidth: 1,
                    lineStyle: LineStyle.Solid
                });
            }

            const skipConfirm = chartTpSlPrefsRef.current.fastScalperMode || dontAskDragConfirmRef.current || (typeof localStorage !== 'undefined' && localStorage.getItem('dontAskDragConfirm') === 'true');
            if (skipConfirm) {
                executeOrderModification(modData);
            } else {
                pendingModificationRef.current = modData;
                setPendingModification(modData);
            }
        };

        const handleMouseDown = (e: MouseEvent) => {
            if (e.button !== 0 || isPillDragActive) return;
            startDragAt(e.clientX, e.clientY, false, e);
        };

        const handleMouseMove = (e: MouseEvent) => {
            if (isPillDragActive) return;
            moveDragAt(e.clientY, false, undefined, e.shiftKey, e.altKey);
        };

        const handleMouseUp = (e: MouseEvent) => {
            if (isPillDragActive) return;
            finishDragAt(e.clientY);
        };

        const handleKeyDownDragAbort = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && isDown) {
                isPillDragActive = false;
                cancelActiveLineDrag();
                toast('Drag cancelled (Esc)', { icon: '↩️' });
            }
        };

        startPillDragRef.current = (order: OpenLimitOrder, _clientX: number, clientY: number, isTouch: boolean) => {
            if (isModifyingRef.current || pendingModificationRef.current || !selectedApiKeyId) return;
            if (chartTpSlPrefsRef.current.interactionMode === 'locked') return;
            isPillDragActive = true;
            beginDragForOrder(order, isTouch);

            // Anchor drag offset to the actual order price line so grabbing a collision-nudged pill
            // NEVER causes a vertical jump before the user moves!
            const chartRect = container.getBoundingClientRect();
            const orderCoord = candlestickSeriesRef.current?.priceToCoordinate(order.price as any);
            const pillYOffset =
                orderCoord !== null && orderCoord !== undefined && Number.isFinite(Number(orderCoord))
                    ? (chartRect.top + Number(orderCoord)) - clientY
                    : 0;
            let didMove = false;

            const onPtrMove = (ev: PointerEvent) => {
                if (!isDown) return;
                didMove = true;
                moveDragAt(ev.clientY + pillYOffset, ev.pointerType === 'touch', ev, ev.shiftKey, ev.altKey);
            };
            const onPtrEnd = (ev: PointerEvent) => {
                isPillDragActive = false;
                window.removeEventListener('pointermove', onPtrMove);
                window.removeEventListener('pointerup', onPtrEnd);
                window.removeEventListener('pointercancel', onPtrCancel);
                if (isDown) {
                    if (!didMove) {
                        cancelActiveLineDrag();
                    } else {
                        finishDragAt(ev.clientY + pillYOffset);
                    }
                }
            };
            const onPtrCancel = () => {
                isPillDragActive = false;
                window.removeEventListener('pointermove', onPtrMove);
                window.removeEventListener('pointerup', onPtrEnd);
                window.removeEventListener('pointercancel', onPtrCancel);
                cancelActiveLineDrag();
            };
            window.addEventListener('pointermove', onPtrMove, { passive: false });
            window.addEventListener('pointerup', onPtrEnd);
            window.addEventListener('pointercancel', onPtrCancel);
        };

        let isPinchingChart = false;
        let pinchStartDist = 0;
        let pinchStartRange: { from: number; to: number } | null = null;
        let pinchMidRatio = 0.5;

        const cancelActiveLineDrag = () => {
            dragPreviewRef.current = null;
            dragOverlaySyncRef.current?.();
            if (!isDown) return;
            isDown = false;
            draggingOrderIdRef.current = null;
            if (ghostLineRef.current && candlestickSeriesRef.current) {
                try {
                    candlestickSeriesRef.current.removePriceLine(ghostLineRef.current);
                } catch {}
                ghostLineRef.current = null;
            }
            restoreChartInteractionOptions();
        };

        const handleTouchStart = (e: TouchEvent) => {
            if (e.touches.length === 2) {
                // Cancel any 1-finger line drag and switch to 2-finger chart pinch zoom
                cancelActiveLineDrag();
                if (e.cancelable) e.preventDefault();
                e.stopPropagation();

                const t0 = e.touches[0];
                const t1 = e.touches[1];
                const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
                const visibleRange = chartRef.current?.timeScale()?.getVisibleLogicalRange?.();
                if (dist > 5 && visibleRange && typeof visibleRange.from === 'number' && typeof visibleRange.to === 'number') {
                    isPinchingChart = true;
                    pinchStartDist = dist;
                    pinchStartRange = { from: visibleRange.from, to: visibleRange.to };
                    const chartRect = container.getBoundingClientRect();
                    const midX = (t0.clientX + t1.clientX) / 2 - chartRect.left;
                    pinchMidRatio = chartRect.width > 0 ? Math.max(0.05, Math.min(0.95, midX / chartRect.width)) : 0.5;
                    chartRef.current?.applyOptions({ handleScroll: false, handleScale: false });
                }
                return;
            }
            if (e.touches.length !== 1 || isPinchingChart) return;
            const touch = e.touches[0];
            startDragAt(touch.clientX, touch.clientY, true, e);
        };

        const handleTouchMove = (e: TouchEvent) => {
            if (isPinchingChart && e.touches.length >= 2 && pinchStartRange && pinchStartDist > 0) {
                if (e.cancelable) e.preventDefault();
                e.stopPropagation();

                const t0 = e.touches[0];
                const t1 = e.touches[1];
                const currentDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
                if (currentDist > 5) {
                    const scale = currentDist / pinchStartDist;
                    const startSpan = Math.max(5, pinchStartRange.to - pinchStartRange.from);
                    const newSpan = Math.max(10, Math.min(1500, startSpan / scale));
                    const anchorLogical = pinchStartRange.from + startSpan * pinchMidRatio;
                    const newFrom = anchorLogical - newSpan * pinchMidRatio;
                    const newTo = anchorLogical + newSpan * (1 - pinchMidRatio);
                    chartRef.current?.timeScale()?.setVisibleLogicalRange?.({ from: newFrom, to: newTo });
                }
                return;
            }
            if (!isDown) return;
            const touch = e.touches[0] || e.changedTouches[0];
            if (!touch) return;
            moveDragAt(touch.clientY, true, e);
        };

        const handleTouchEnd = (e: TouchEvent) => {
            if (isPinchingChart) {
                if (e.touches.length < 2) {
                    isPinchingChart = false;
                    pinchStartDist = 0;
                    pinchStartRange = null;
                    restoreChartInteractionOptions();
                }
                return;
            }
            if (!isDown) return;
            const touch = e.changedTouches[0] || e.touches[0];
            finishDragAt(touch ? touch.clientY : null);
        };

        container.addEventListener('mousedown', handleMouseDown, { capture: true });
        container.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        window.addEventListener('blur', cancelActiveLineDrag);
        window.addEventListener('keydown', handleKeyDownDragAbort);

        container.addEventListener('touchstart', handleTouchStart, { capture: true, passive: false });
        window.addEventListener('touchmove', handleTouchMove, { passive: false });
        window.addEventListener('touchend', handleTouchEnd);
        window.addEventListener('touchcancel', handleTouchEnd);

        return () => {
            startPillDragRef.current = null;
            cancelActiveLineDrag();
            container.removeEventListener('mousedown', handleMouseDown, { capture: true });
            container.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            window.removeEventListener('blur', cancelActiveLineDrag);
            window.removeEventListener('keydown', handleKeyDownDragAbort);

            container.removeEventListener('touchstart', handleTouchStart, { capture: true });
            window.removeEventListener('touchmove', handleTouchMove);
            window.removeEventListener('touchend', handleTouchEnd);
            window.removeEventListener('touchcancel', handleTouchEnd);
        };
    }, [symbol, selectedApiKeyId]);

    return {
        pendingModification,
        isModifyingOrder,
        setIsModifyingOrder,
        dontAskDragConfirm,
        setDontAskDragConfirm,
        dontAskDragConfirmRef,
        unlockedOrderId,
        setUnlockedOrderId,
        cancellingChartOrderId,
        isMovingBreakeven,
        optimisticModOverlay,
        chartTpSlPrefs,
        handleUpdateChartTpSlPrefs,
        wallsLiveRef,
        dragPreviewRef,
        entryBracketDragPreviewRef,
        dragOverlaySyncRef,
        startPillDragRef,
        executeOrderModification,
        cancelOrderModification,
        handleInlinePriceEdit,
        handleCancelChartOrder,
        handleMoveChartSlToBreakeven,
        handleStartEntryBracketDrag,
    };
}
