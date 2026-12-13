import { useState, useEffect, useRef, useCallback } from 'react';
import { manualTradeService } from '../services/manualTradeService';
import { getThermalProfile } from '@/utils/deviceProfile';

export interface OpenLimitOrder {
  id: string;
  side: 'buy' | 'sell';
  price: number;
  amount: number;
  filled: number;
  remaining: number;
  isSoftwareSL?: boolean;
  mode?: string;
  type?: string;
  rawType?: string;
  entryPrice?: number;
  isIceberg?: boolean;
  icebergQty?: number;
  status?: string;
  autoBreakevenEnabled?: boolean;
  breakevenActivated?: boolean;
  antiWickMode?: string;
  antiWickState?: string;
  antiWickRemainingSec?: number;
}

/**
 * Live polling hook for open limit orders on the selected exchange API.
 *
 * BUG-05 fix: isMountedRef guards against state updates on unmounted component
 *             and stale fetches after apiKeyId/symbol changes.
 * BUG-11 fix: Dev-only debug logging so errors are visible during development
 *             without polluting production console.
 *
 * - Polls every `intervalMs` (default 2s desktop, 6s on thermal-guarded devices)
 * - Pauses automatically when the browser tab is hidden (Page Visibility API)
 * - On error, backs off silently in production
 */
export const useOpenOrders = (
  apiKeyId: string | number | null,
  symbol: string,
  intervalMs?: number,
  enabled: boolean = true
): OpenLimitOrder[] => {
  const [orders, setOrders] = useState<OpenLimitOrder[]>([]);
  const ordersRef = useRef<OpenLimitOrder[]>([]);
  const lastExchangeOrdersRef = useRef<OpenLimitOrder[]>([]);
  const lastSoftwareSlsRef = useRef<OpenLimitOrder[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isVisibleRef = useRef(typeof document !== 'undefined' ? document.visibilityState === 'visible' : true);
  const isMountedRef = useRef(true); // BUG-05: mount guard
  const activeScopeRef = useRef<string>('');
  const consecutiveOrderErrorsRef = useRef<number>(0);
  const consecutiveSlErrorsRef = useRef<number>(0);
  // Short-lived optimistic tombstone IDs so in-flight HTTP polls cannot resurrect cancelled lines
  const tombstoneMapRef = useRef<Map<string, number>>(new Map());
  // Short-lived optimistic added/synced/modified order lines so chart stays locked to new price across stale polls
  const optimisticOrdersRef = useRef<
    Map<string, OpenLimitOrder & { _exp: number; _expectedPrice?: number; _stalePrices?: number[] }>
  >(new Map());
  // Monotonic poll sequence & mutation epoch guards prevent out-of-order/pre-mutation polls from overwriting fresh state
  const fetchSeqRef = useRef<number>(0);
  const lastAppliedSeqRef = useRef<number>(0);
  const mutationEpochRef = useRef<number>(0);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  const thermalProfile = getThermalProfile();
  const effectiveIntervalMs =
    intervalMs === undefined || thermalProfile.isThermalGuardActive
      ? Math.max(intervalMs ?? 2000, thermalProfile.timings.openOrdersPollMs)
      : intervalMs;

  const fetchOrders = useCallback(async (forceRefresh: boolean = false) => {
    // BUG-05 fix: skip stale fetches after unmount, when disabled, or when tab is hidden
    if (
      !enabled ||
      !apiKeyId ||
      !symbol ||
      !isVisibleRef.current ||
      !isMountedRef.current ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      return;
    }
    const requestScope = `${apiKeyId}:${String(symbol).trim().toUpperCase()}`;
    const mySeq = ++fetchSeqRef.current;
    const myEpoch = mutationEpochRef.current;
    try {
      const numKey = Number(apiKeyId);
      let openOrdersFailed = false;
      let slFailed = false;
      const [openOrdersData, slData] = await Promise.all([
        manualTradeService.getOpenLimitOrders(numKey, symbol, forceRefresh).catch(() => {
          openOrdersFailed = true;
          return null;
        }),
        manualTradeService.getActiveSoftwareBrackets(numKey, symbol, forceRefresh).catch(() => {
          slFailed = true;
          return null;
        })
      ]);

      // Guard again after await — discard if unmounted, scope changed, superseded by newer poll,
      // or an optimistic mutation occurred while this poll was in flight.
      if (
        isMountedRef.current &&
        enabled &&
        activeScopeRef.current === requestScope &&
        mySeq >= lastAppliedSeqRef.current &&
        myEpoch === mutationEpochRef.current
      ) {
        lastAppliedSeqRef.current = mySeq;
        const now = Date.now();
        const tombstones = tombstoneMapRef.current;
        for (const [tid, exp] of tombstones.entries()) {
          if (exp <= now) tombstones.delete(tid);
        }

        let limitOrders: OpenLimitOrder[];
        if (openOrdersFailed) {
          consecutiveOrderErrorsRef.current += 1;
          // Preserve last confirmed exchange orders (including exchange STOP orders) across 1-2 transient blips
          // so chart lines don't falsely vanish, even if triggered by a forced post-mutation refresh;
          // tombstones & optimistic additions still apply below. Clear on sustained outage (> 2 failures).
          limitOrders = consecutiveOrderErrorsRef.current <= 2 ? lastExchangeOrdersRef.current : [];
          if (consecutiveOrderErrorsRef.current > 2) {
            lastExchangeOrdersRef.current = [];
          }
        } else {
          consecutiveOrderErrorsRef.current = 0;
          limitOrders = (openOrdersData?.orders ?? (Array.isArray(openOrdersData) ? openOrdersData : [])).map((o: any) => ({
            ...o,
            entryPrice: o.entryPrice ? Number(o.entryPrice) : undefined,
            isIceberg: Boolean(o.isIceberg),
            icebergQty: o.icebergQty ? Number(o.icebergQty) : undefined
          }));
          lastExchangeOrdersRef.current = limitOrders;
        }

        let softwareSLs: OpenLimitOrder[];
        if (slFailed) {
          consecutiveSlErrorsRef.current += 1;
          softwareSLs = consecutiveSlErrorsRef.current <= 2 ? lastSoftwareSlsRef.current : [];
          if (consecutiveSlErrorsRef.current > 2) {
            lastSoftwareSlsRef.current = [];
          }
        } else {
          consecutiveSlErrorsRef.current = 0;
          const rawSLs = Array.isArray(slData) ? slData : [];
          softwareSLs = rawSLs
            .filter((sl: any) => sl.status !== 'chasing' && sl.status !== 'pegging' && sl.type !== 'smart_peg')
            .map((sl: any) => ({
              id: String(sl.id),
              side: sl.side,
              price: Number(sl.trigger_price ?? sl.price ?? 0),
              amount: Number(sl.amount ?? 0),
              filled: 0,
              remaining: Number(sl.amount ?? 0),
              isSoftwareSL: true,
              mode: sl.mode,
              type: sl.type,
              entryPrice: sl.entry_price ? Number(sl.entry_price) : undefined,
              status: sl.status ? String(sl.status) : undefined,
              autoBreakevenEnabled: Boolean(sl.auto_breakeven_enabled),
              breakevenActivated: Boolean(sl.breakeven_activated),
              antiWickMode: sl.anti_wick_mode ? String(sl.anti_wick_mode) : undefined,
              antiWickState: sl.anti_wick_state ? String(sl.anti_wick_state) : undefined,
              antiWickRemainingSec: Number(sl.anti_wick_remaining_sec || 0),
            }))
            .filter((sl: any) => sl.price > 0);
          lastSoftwareSlsRef.current = softwareSLs;
        }
        const deduped = new Map<string, OpenLimitOrder>();
        for (const o of limitOrders) {
          if (o?.id !== undefined && o?.id !== null && String(o.id) !== '') {
            const id = String(o.id);
            const exp = tombstones.get(id);
            if (exp && exp > now) continue;
            deduped.set(id, { ...o, id });
          }
        }
        for (const sl of softwareSLs) {
          if (sl.id) {
            const id = String(sl.id);
            const exp = tombstones.get(id);
            if (exp && exp > now) continue;
            deduped.set(id, sl);
          }
        }
        const optMap = optimisticOrdersRef.current;
        for (const [oid, optOrder] of optMap.entries()) {
          const tExp = tombstones.get(oid);
          if (optOrder._exp <= now || (tExp && tExp > now)) {
            optMap.delete(oid);
            continue;
          }
          const serverOrder = deduped.get(oid);
          if (serverOrder) {
            const expectedPx = optOrder._expectedPrice;
            if (expectedPx !== undefined && Number.isFinite(expectedPx) && expectedPx > 0) {
              const expTol = Math.max(1e-8, Math.abs(expectedPx) * 0.0001);
              if (Math.abs(serverOrder.price - expectedPx) <= expTol) {
                // Server confirmed the updated price — release optimistic lock.
                optMap.delete(oid);
              } else {
                const staleList = optOrder._stalePrices;
                const matchesStaleOld =
                  Array.isArray(staleList) &&
                  staleList.some(
                    (oldPx) =>
                      Number.isFinite(oldPx) &&
                      oldPx > 0 &&
                      Math.abs(serverOrder.price - oldPx) <= Math.max(1e-8, Math.abs(oldPx) * 0.0001)
                  );
                if (matchesStaleOld || !staleList || staleList.length === 0) {
                  // Server still returned a pre-edit price for the same order ID — keep optimistic price.
                  deduped.set(oid, {
                    ...serverOrder,
                    price: expectedPx,
                  });
                } else {
                  // Server moved to a genuinely new price (e.g. trailing ratchet) — accept authoritative price.
                  optMap.delete(oid);
                }
              }
            } else {
              optMap.delete(oid);
            }
          } else {
            const { _exp, _expectedPrice, _stalePrices, ...cleanOrder } = optOrder;
            deduped.set(oid, cleanOrder);
          }
        }
        setOrders(Array.from(deduped.values()));
      }
    } catch (err) {
      // BUG-11 fix: dev-only logging, silent in production
      if (import.meta.env.DEV) {
        console.debug('[useOpenOrders] poll error:', err);
      }
    }
  }, [apiKeyId, symbol, enabled]);

  // Page Visibility API — pause polling when tab is hidden
  useEffect(() => {
    const handleVisibility = () => {
      isVisibleRef.current = document.visibilityState === 'visible';
      if (isVisibleRef.current && enabled) fetchOrders(); // Immediate refresh on tab focus
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [fetchOrders, enabled]);

  // Immediate refresh & 0ms optimistic cancellation sync on custom events
  useEffect(() => {
    const handleRefresh = () => {
      if (enabled) {
        manualTradeService.invalidatePollCache(apiKeyId);
        fetchOrders(true);
      }
    };
    const handleOptimisticRemove = (e: Event) => {
      if (!enabled) return;
      const detail = (e as CustomEvent<{
        orderId?: string;
        orderIds?: string[];
        apiKeyId?: string | number;
      }>).detail;
      if (detail?.apiKeyId !== undefined && detail?.apiKeyId !== null && String(detail.apiKeyId) !== String(apiKeyId)) {
        return;
      }
      const targets = new Set<string>();
      if (detail?.orderId) targets.add(String(detail.orderId));
      if (Array.isArray(detail?.orderIds)) {
        for (const id of detail.orderIds) {
          if (id) targets.add(String(id));
        }
      }
      if (targets.size === 0) return;

      mutationEpochRef.current += 1;
      const expiry = Date.now() + 5000;
      targets.forEach((id) => {
        tombstoneMapRef.current.set(id, expiry);
        optimisticOrdersRef.current.delete(id);
      });
      lastExchangeOrdersRef.current = lastExchangeOrdersRef.current.filter((o) => !targets.has(String(o.id)));
      lastSoftwareSlsRef.current = lastSoftwareSlsRef.current.filter((o) => !targets.has(String(o.id)));
      setOrders((prev) => prev.filter((o) => !targets.has(String(o.id))));
    };
    const handleOptimisticClear = (e: Event) => {
      if (!enabled) return;
      const detail = (e as CustomEvent<{ apiKeyId?: string | number }> | undefined)?.detail;
      if (detail?.apiKeyId !== undefined && detail?.apiKeyId !== null && String(detail.apiKeyId) !== String(apiKeyId)) {
        return;
      }
      mutationEpochRef.current += 1;
      const expiry = Date.now() + 5000;
      for (const o of ordersRef.current) {
        if (o?.id) tombstoneMapRef.current.set(String(o.id), expiry);
      }
      optimisticOrdersRef.current.clear();
      lastExchangeOrdersRef.current = [];
      lastSoftwareSlsRef.current = [];
      setOrders([]);
    };
    const handleOptimisticAdd = (e: Event) => {
      if (!enabled) return;
      const detail = (e as CustomEvent<{
        order?: OpenLimitOrder;
        orders?: OpenLimitOrder[];
        replaceId?: string;
        apiKeyId?: string | number;
        symbol?: string;
      }>).detail;
      if (!detail) return;
      if (detail.apiKeyId !== undefined && detail.apiKeyId !== null && String(detail.apiKeyId) !== String(apiKeyId)) {
        return;
      }
      if (detail.symbol && symbol && String(detail.symbol).trim().toUpperCase() !== String(symbol).trim().toUpperCase()) {
        return;
      }
      const incoming = [
        ...(Array.isArray(detail.orders) ? detail.orders : []),
        ...(detail.order ? [detail.order] : []),
      ].filter((o) => o && o.id && Number(o.price) > 0);
      if (incoming.length === 0 && !detail.replaceId) return;

      mutationEpochRef.current += 1;
      const repId = detail.replaceId ? String(detail.replaceId) : '';
      if (repId) {
        optimisticOrdersRef.current.delete(repId);
        tombstoneMapRef.current.set(repId, Date.now() + 5000);
      }

      const exp = Date.now() + 4500;
      for (const raw of incoming) {
        const oid = String(raw.id);
        const existingOpt = optimisticOrdersRef.current.get(oid);
        const existingCur = ordersRef.current.find((o) => String(o.id) === oid);
        const preservedEntryPrice =
          raw.entryPrice !== undefined ? raw.entryPrice : (existingOpt?.entryPrice ?? existingCur?.entryPrice);
        const preservedRawType =
          raw.rawType !== undefined ? raw.rawType : (existingOpt?.rawType ?? existingCur?.rawType);
        const nextPrice = Number(raw.price);
        const prevPrice = existingCur?.price ?? existingOpt?.price;
        const mergedStale = Array.from(
          new Set([
            ...(existingOpt?._stalePrices || []),
            ...(prevPrice !== undefined && prevPrice > 0 && Math.abs(prevPrice - nextPrice) > Math.max(1e-8, prevPrice * 0.0001)
              ? [prevPrice]
              : []),
          ])
        );
        tombstoneMapRef.current.delete(oid);
        optimisticOrdersRef.current.set(oid, {
          ...raw,
          id: oid,
          price: nextPrice,
          amount: Number(raw.amount ?? 0),
          filled: Number(raw.filled ?? 0),
          remaining: Number(raw.remaining ?? raw.amount ?? 0),
          ...(preservedEntryPrice !== undefined ? { entryPrice: preservedEntryPrice } : {}),
          ...(preservedRawType !== undefined ? { rawType: preservedRawType } : {}),
          _exp: exp,
          ...(mergedStale.length > 0 ? { _expectedPrice: nextPrice, _stalePrices: mergedStale } : {}),
        });
      }

      setOrders((prev) => {
        const nextMap = new Map<string, OpenLimitOrder>();
        for (const o of prev) {
          const oid = String(o.id);
          if (repId && oid === repId) continue;
          nextMap.set(oid, o);
        }
        for (const raw of incoming) {
          const oid = String(raw.id);
          const existing = nextMap.get(oid);
          const preservedEntryPrice =
            raw.entryPrice !== undefined ? raw.entryPrice : existing?.entryPrice;
          const preservedRawType =
            raw.rawType !== undefined ? raw.rawType : existing?.rawType;
          nextMap.set(oid, {
            ...raw,
            id: oid,
            price: Number(raw.price),
            amount: Number(raw.amount ?? 0),
            filled: Number(raw.filled ?? 0),
            remaining: Number(raw.remaining ?? raw.amount ?? 0),
            ...(preservedEntryPrice !== undefined ? { entryPrice: preservedEntryPrice } : {}),
            ...(preservedRawType !== undefined ? { rawType: preservedRawType } : {}),
          });
        }
        return Array.from(nextMap.values());
      });
    };
    const handleRollbackRemove = (e: Event) => {
      if (!enabled) return;
      mutationEpochRef.current += 1;
      const detail = (e as CustomEvent<{ orderIds?: string[] }> | undefined)?.detail;
      if (Array.isArray(detail?.orderIds) && detail.orderIds.length > 0) {
        for (const id of detail.orderIds) {
          if (id) tombstoneMapRef.current.delete(String(id));
        }
      } else {
        tombstoneMapRef.current.clear();
      }
      fetchOrders(true);
    };

    const handleOptimisticSwap = (event: Event) => {
      if (!enabled) return;
      const detail = (event as CustomEvent<{
        oldOrderId?: string;
        newOrderId?: string;
        newPrice?: number;
        oldPrice?: number;
        apiKeyId?: string | number;
        symbol?: string;
      }>).detail;
      if (!detail) return;
      if (detail.apiKeyId !== undefined && detail.apiKeyId !== null && String(detail.apiKeyId) !== String(apiKeyId)) {
        return;
      }
      if (detail.symbol && symbol && String(detail.symbol).trim().toUpperCase() !== String(symbol).trim().toUpperCase()) {
        return;
      }
      const oldId = detail.oldOrderId ? String(detail.oldOrderId) : '';
      const newId = detail.newOrderId ? String(detail.newOrderId) : '';
      if (!oldId) return;
      const resolvedId = newId || oldId;

      mutationEpochRef.current += 1;
      const existingOpt = optimisticOrdersRef.current.get(oldId) || optimisticOrdersRef.current.get(resolvedId);
      const existing = ordersRef.current.find((o) => String(o.id) === oldId) || existingOpt;

      if (oldId !== resolvedId) {
        optimisticOrdersRef.current.delete(oldId);
        tombstoneMapRef.current.set(oldId, Date.now() + 5000);
      }

      if (existing) {
        const nextPrice = typeof detail.newPrice === 'number' && detail.newPrice > 0 ? detail.newPrice : existing.price;
        const resolvedOldPrice =
          typeof detail.oldPrice === 'number' && detail.oldPrice > 0 ? detail.oldPrice : existing.price;
        const staleSet = new Set<number>(existingOpt?._stalePrices || []);
        if (resolvedOldPrice > 0 && Math.abs(resolvedOldPrice - nextPrice) > Math.max(1e-8, resolvedOldPrice * 0.0001)) {
          staleSet.add(resolvedOldPrice);
        }
        if (existing.price > 0 && Math.abs(existing.price - nextPrice) > Math.max(1e-8, existing.price * 0.0001)) {
          staleSet.add(existing.price);
        }
        const { _exp: _ignoreExp, _expectedPrice: _ignoreExpected, _stalePrices: _ignoreStale, ...baseExisting } = existing as any;
        const updatedOrder: OpenLimitOrder = {
          ...baseExisting,
          id: resolvedId,
          price: nextPrice,
        };
        tombstoneMapRef.current.delete(resolvedId);
        optimisticOrdersRef.current.set(resolvedId, {
          ...updatedOrder,
          _exp: Date.now() + 5000,
          _expectedPrice: nextPrice,
          _stalePrices: Array.from(staleSet),
        });
      }

      const applySwapToList = (list: OpenLimitOrder[]): OpenLimitOrder[] => {
        const nextMap = new Map<string, OpenLimitOrder>();
        for (const o of list) {
          const oid = String(o.id);
          if (oid === oldId) {
            const updated: OpenLimitOrder = {
              ...o,
              id: resolvedId,
              price: typeof detail.newPrice === 'number' && detail.newPrice > 0 ? detail.newPrice : o.price,
            };
            if (!nextMap.has(resolvedId)) {
              nextMap.set(resolvedId, updated);
            }
          } else {
            nextMap.set(oid, o);
          }
        }
        return Array.from(nextMap.values());
      };

      lastExchangeOrdersRef.current = applySwapToList(lastExchangeOrdersRef.current);
      lastSoftwareSlsRef.current = applySwapToList(lastSoftwareSlsRef.current);
      setOrders(applySwapToList);
    };

    window.addEventListener('refreshOpenOrders', handleRefresh);
    window.addEventListener('optimisticAddOpenOrder', handleOptimisticAdd);
    window.addEventListener('optimisticRemoveOpenOrder', handleOptimisticRemove);
    window.addEventListener('optimisticClearOpenOrders', handleOptimisticClear);
    window.addEventListener('rollbackRemoveOpenOrder', handleRollbackRemove);
    window.addEventListener('optimisticSwapOpenOrder', handleOptimisticSwap);
    return () => {
      window.removeEventListener('refreshOpenOrders', handleRefresh);
      window.removeEventListener('optimisticAddOpenOrder', handleOptimisticAdd);
      window.removeEventListener('optimisticRemoveOpenOrder', handleOptimisticRemove);
      window.removeEventListener('optimisticClearOpenOrders', handleOptimisticClear);
      window.removeEventListener('rollbackRemoveOpenOrder', handleRollbackRemove);
      window.removeEventListener('optimisticSwapOpenOrder', handleOptimisticSwap);
    };
  }, [fetchOrders, enabled, apiKeyId, symbol]);

  // Polling loop with proper mount guard
  useEffect(() => {
    if (!enabled || !apiKeyId || !symbol) {
      isMountedRef.current = false;
      activeScopeRef.current = '';
      consecutiveOrderErrorsRef.current = 0;
      consecutiveSlErrorsRef.current = 0;
      lastExchangeOrdersRef.current = [];
      lastSoftwareSlsRef.current = [];
      optimisticOrdersRef.current.clear();
      tombstoneMapRef.current.clear();
      lastAppliedSeqRef.current = 0;
      mutationEpochRef.current += 1;
      setOrders([]);
      return;
    }

    const nextScope = `${apiKeyId}:${String(symbol).trim().toUpperCase()}`;
    const scopeChanged = activeScopeRef.current !== nextScope;
    activeScopeRef.current = nextScope;
    isMountedRef.current = true; // BUG-05: mark mounted on (re)run
    consecutiveOrderErrorsRef.current = 0;
    consecutiveSlErrorsRef.current = 0;
    optimisticOrdersRef.current.clear();
    tombstoneMapRef.current.clear();
    lastAppliedSeqRef.current = 0;
    mutationEpochRef.current += 1;
    if (scopeChanged) {
      lastExchangeOrdersRef.current = [];
      lastSoftwareSlsRef.current = [];
      setOrders([]);
    }

    fetchOrders(); // Immediate fetch on mount or dependency change
    timerRef.current = setInterval(() => fetchOrders(false), effectiveIntervalMs);

    return () => {
      isMountedRef.current = false; // BUG-05: mark unmounted before cleanup
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [fetchOrders, effectiveIntervalMs, enabled, apiKeyId, symbol]);

  return orders;
};
