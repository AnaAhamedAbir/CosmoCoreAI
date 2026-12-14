import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'react-hot-toast';
import type { ISeriesApi } from 'lightweight-charts';
import { manualTradeService, type FastPositionResponse } from '@/services/manualTradeService';
import type { OpenLimitOrder } from '@/hooks/useOpenOrders';
import { computeTradePnl, formatCompactPnl, resolveEffectiveEntryContext, resolveOrderEntryContext } from '@/utils/positionPnl';
import { formatDisplayPrice } from './orderFlowHelpers';
import type { PendingOrderModification } from './hooks/useChartOrderDrag';

export interface OrderDragConfirmModalProps {
    pendingModification: PendingOrderModification | null;
    isModifyingOrder: boolean;
    setIsModifyingOrder: React.Dispatch<React.SetStateAction<boolean>>;
    dontAskDragConfirm: boolean;
    setDontAskDragConfirm: React.Dispatch<React.SetStateAction<boolean>>;
    dontAskDragConfirmRef: React.MutableRefObject<boolean>;
    cancelOrderModification: (mod: PendingOrderModification) => void;
    executeOrderModification: (mod: PendingOrderModification) => Promise<void>;
    selectedApiKeyId: string | null;
    activePosition: FastPositionResponse | null;
    openOrders: OpenLimitOrder[];
    symbol: string;
    candlestickSeriesRef: React.MutableRefObject<ISeriesApi<'Candlestick'> | null>;
    wallLinesRef: React.MutableRefObject<Map<string, any>>;
}

export const OrderDragConfirmModal: React.FC<OrderDragConfirmModalProps> = ({
    pendingModification,
    isModifyingOrder,
    setIsModifyingOrder,
    dontAskDragConfirm,
    setDontAskDragConfirm,
    dontAskDragConfirmRef,
    cancelOrderModification,
    executeOrderModification,
    selectedApiKeyId,
    activePosition,
    openOrders,
    symbol,
    candlestickSeriesRef,
    wallLinesRef,
}) => {
    return (
            <AnimatePresence>
                {pendingModification && (
                    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0, y: 10 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.95, opacity: 0, y: 10 }}
                            transition={{ duration: 0.15 }}
                            className="cosmo-theme-modal relative w-full max-w-md bg-white dark:bg-gradient-to-b dark:from-[#131b2e] dark:via-[#0f1524] dark:to-[#0a0e18] border border-gray-200 dark:border-cyan-500/30 rounded-2xl shadow-2xl dark:shadow-[0_0_50px_rgba(0,0,0,0.85)] p-6 overflow-hidden text-gray-900 dark:text-white transition-colors"
                        >
                            {/* Glowing top line */}
                            <div className={`absolute top-0 left-0 right-0 h-[2px] ${pendingModification.isSL ? 'bg-gradient-to-r from-red-500 via-amber-500 to-rose-500 shadow-[0_0_12px_rgba(239,68,68,0.6)]' : 'bg-gradient-to-r from-cyan-500 via-blue-500 to-emerald-500 shadow-[0_0_12px_rgba(6,182,212,0.6)]'}`} />

                            {/* Modal Header */}
                            <div className="flex items-center justify-between pb-4 border-b border-gray-200 dark:border-white/10">
                                <div className="flex items-center gap-2.5">
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-lg ${pendingModification.isSL ? 'bg-red-500/10 dark:bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/25 dark:border-red-500/30' : 'bg-cyan-500/10 dark:bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border border-cyan-500/25 dark:border-cyan-500/30'}`}>
                                        {pendingModification.isSL ? '🛡️' : '🔄'}
                                        </div>
                                    <div>
                                        <h3 className="font-semibold text-base tracking-wide text-gray-900 dark:text-white">
                                            {pendingModification.isSL ? 'Confirm Stop-Loss Adjustment' : 'Confirm Order Adjustment'}
                                        </h3>
                                        <p className="text-xs text-gray-500 dark:text-gray-400">
                                            Verify price change before updating
                                        </p>
                                        </div>
                                    </div>
                                <button
                                    onClick={() => cancelOrderModification(pendingModification)}
                                    className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                    title="Cancel"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                                </button>
                                </div>

                            {/* Order Details Body */}
                            <div className="py-5 space-y-4">
                                {/* Badge & Symbol */}
                                <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200 dark:border-white/5">
                                    <div className="flex items-center gap-2">
                                        <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${pendingModification.side === 'buy' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'}`}>
                                            {pendingModification.side}
                                        </span>
                                        <span className="font-mono font-bold text-sm text-gray-800 dark:text-gray-200">
                                            {pendingModification.symbol}
                                        </span>
                                        </div>
                                    <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border border-cyan-500/20">
                                        {pendingModification.isSL ? `${pendingModification.modeName} SL` : 'LIMIT'}
                                    </span>
                                    </div>

                                {/* Price Comparison Grid */}
                                <div className="grid grid-cols-2 gap-3">
                                    {/* Original Price */}
                                    <div className="p-3 rounded-xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-white/5 flex flex-col justify-center">
                                        <span className="text-[11px] text-gray-500 dark:text-gray-400 uppercase tracking-wider">Previous Price</span>
                                        <span className="font-mono text-base font-bold text-gray-800 dark:text-gray-300 mt-0.5">
                                            ${pendingModification.originalPrice < 1 ? pendingModification.originalPrice.toFixed(6) : pendingModification.originalPrice.toFixed(4)}
                                        </span>
                                        </div>

                                    {/* New Price */}
                                    <div className={`p-3 rounded-xl border flex flex-col justify-center ${pendingModification.isSL ? 'border-red-500/30 bg-red-50/80 dark:bg-red-950/20' : 'border-cyan-500/30 bg-cyan-50/80 dark:bg-cyan-950/20'}`}>
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 uppercase tracking-wider">New Target</span>
                                            {(() => {
                                                const diff = pendingModification.newPrice - pendingModification.originalPrice;
                                                const pct = (diff / pendingModification.originalPrice) * 100;
                                                const isPositive = diff >= 0;
                                                return (
                                                    <span className={`text-[10px] font-mono font-semibold ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                                        {isPositive ? '+' : ''}{pct.toFixed(2)}%
                                                    </span>
                                                );
                                            })()}
                                            </div>
                                        <span className={`font-mono text-base font-bold mt-0.5 ${pendingModification.isSL ? 'text-red-600 dark:text-red-400' : 'text-cyan-600 dark:text-cyan-400'}`}>
                                            ${pendingModification.newPrice < 1 ? pendingModification.newPrice.toFixed(6) : pendingModification.newPrice.toFixed(4)}
                                        </span>
                                        </div>
                                    </div>

                                {/* Market Reference */}
                                <div className="flex items-center justify-between text-xs px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-white/[0.02] border border-gray-200 dark:border-white/5 text-gray-500 dark:text-gray-400">
                                    <span>Live Market Price</span>
                                    <span className="font-mono font-medium text-gray-800 dark:text-gray-200">
                                        ${pendingModification.livePrice < 1 ? pendingModification.livePrice.toFixed(6) : pendingModification.livePrice.toFixed(4)}
                                    </span>
                                    </div>

                                {(() => {
                                    const order = pendingModification.targetOrder;
                                    if (!order.isSoftwareSL && order.mode !== 'TP') return null;
                                    const fallback = resolveEffectiveEntryContext(activePosition, openOrders, symbol);
                                    const ctx = resolveOrderEntryContext(order, fallback);
                                    if (!ctx) return null;
                                    const pnl = computeTradePnl({
                                        entryPrice: ctx.entryPrice,
                                        targetPrice: pendingModification.newPrice,
                                        amount: ctx.amount,
                                        side: ctx.side,
                                        isInverse: ctx.isInverse,
                                        contracts: ctx.contracts,
                                        contractSize: ctx.contractSize,
                                    });
                                    if (!pnl) return null;
                                    const isProfit = pnl.pnlUsd >= 0;
                                    return (
                                        <div className={`flex items-center justify-between text-xs px-3.5 py-2 rounded-xl border ${isProfit ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'}`}>
                                            <span>Est. P/L vs Entry (${formatDisplayPrice(ctx.entryPrice)})</span>
                                            <span className="font-mono font-bold">
                                                {formatCompactPnl(pnl.pnlUsd, pnl.pnlPct)}
                                            </span>
                                            </div>
                                    );
                                })()}

                                {/* "Don't ask again" Checkbox */}
                                <label className="flex items-center gap-2.5 text-xs text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 cursor-pointer select-none pt-1">
                                    <input
                                        type="checkbox"
                                        checked={dontAskDragConfirm}
                                        onChange={(e) => {
                                            const val = e.target.checked;
                                            setDontAskDragConfirm(val);
                                            dontAskDragConfirmRef.current = val;
                                            try {
                                                localStorage.setItem('dontAskDragConfirm', String(val));
                                            } catch (e) {}
                                        }}
                                        className="w-4 h-4 rounded bg-white dark:bg-black/40 border border-gray-300 dark:border-white/20 text-cyan-500 focus:ring-0 focus:ring-offset-0 cursor-pointer accent-cyan-500"
                                    />
                                    <span>Don't ask confirmation for drag & drop again</span>
                                </label>
                                </div>

                            {/* Modal Actions */}
                            <div className="flex items-center gap-2 pt-3 border-t border-gray-200 dark:border-white/10">
                                <button
                                    type="button"
                                    disabled={isModifyingOrder}
                                    onClick={() => cancelOrderModification(pendingModification)}
                                    className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-white/5 dark:hover:bg-white/10 border border-gray-300 dark:border-white/10 text-gray-700 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white transition-all disabled:opacity-50 cursor-pointer"
                                    title="Keep order unchanged"
                                >
                                    Cancel
                                </button>
                                {selectedApiKeyId && (
                                    <button
                                        type="button"
                                        disabled={isModifyingOrder}
                                        onClick={async () => {
                                            if (!selectedApiKeyId || !pendingModification) return;
                                            const modSnap = pendingModification;
                                            const key = `order-${modSnap.orderId}`;
                                            const existingLine = wallLinesRef.current.get(key);
                                            // Instant 0ms optimistic line removal before backend/exchange round-trip
                                            if (existingLine) {
                                                try { candlestickSeriesRef.current?.removePriceLine(existingLine); } catch {}
                                                wallLinesRef.current.delete(key);
                                            }
                                            window.dispatchEvent(
                                                new CustomEvent('optimisticRemoveOpenOrder', {
                                                    detail: { orderIds: [modSnap.orderId], apiKeyId: selectedApiKeyId },
                                                })
                                            );
                                            cancelOrderModification(modSnap);
                                            setIsModifyingOrder(true);
                                            try {
                                                const res = await manualTradeService.cancelOrder(parseInt(selectedApiKeyId), modSnap.orderId, modSnap.symbol);
                                                if (Array.isArray(res?.cancelled_ids) && res.cancelled_ids.length > 0) {
                                                    window.dispatchEvent(
                                                        new CustomEvent('optimisticRemoveOpenOrder', {
                                                            detail: { orderIds: res.cancelled_ids, apiKeyId: selectedApiKeyId },
                                                        })
                                                    );
                                                }
                                                window.dispatchEvent(new CustomEvent('refreshOpenOrders'));
                                                toast.success(`🛑 Order #${modSnap.orderId} cancelled.`);
                                            } catch (err: any) {
                                                window.dispatchEvent(
                                                    new CustomEvent('rollbackRemoveOpenOrder', { detail: { orderIds: [modSnap.orderId] } })
                                                );
                                                toast.error('Failed to cancel order: ' + (err.response?.data?.detail || err.message));
                                            } finally {
                                                setIsModifyingOrder(false);
                                            }
                                        }}
                                        className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/20 dark:hover:bg-rose-500 border border-rose-200 dark:border-rose-500/40 text-rose-600 hover:text-rose-700 dark:text-rose-200 dark:hover:text-white transition-all disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1"
                                        title="Cancel this order completely from exchange"
                                    >
                                        <span>✕ Delete Order</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={isModifyingOrder}
                                    onClick={() => executeOrderModification(pendingModification)}
                                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${pendingModification.isSL ? 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 shadow-red-500/20' : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 shadow-cyan-500/20'}`}
                                >
                                    {isModifyingOrder ? (
                                        <>
                                            <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                            <span>Updating...</span>
                                        </>
                                    ) : (
                                        <>
                                            <span>Confirm & Update</span>
                                            <span>✓</span>
                                        </>
                                    )}
                                </button>
                                </div>
                        </motion.div>
                        </div>
                )}
            </AnimatePresence>
    );
};
