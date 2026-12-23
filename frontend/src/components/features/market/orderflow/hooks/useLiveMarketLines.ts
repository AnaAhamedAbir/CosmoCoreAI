import React, { useCallback, useEffect } from 'react';
import { LineStyle, type CandlestickData, type IPriceLine, type ISeriesApi } from 'lightweight-charts';
import { subscribeLiveBbo, subscribeLiveMarkPrice, getLatestLiveBbo, getLatestLiveTick, getLatestMarkPrice } from '@/hooks/useLevel2MarketData';
import type { FastPositionResponse } from '@/services/manualTradeService';
import { SpreadCorridorPrimitive } from '@/components/features/market/SpreadCorridorPrimitive';

export interface UseLiveMarketLinesParams {
    symbol: string;
    exchange: string;
    interval: string;
    currentPrice: number;
    bestBid: number;
    bestAsk: number;
    showLastPriceLine: boolean;
    showBidAsk: boolean;
    showMarkPrice: boolean;
    activePosition: FastPositionResponse | null;
    botStatus: any;
    candlesReadyTick: number;
    candlestickSeriesRef: React.MutableRefObject<ISeriesApi<'Candlestick'> | null>;
    liquidationLineRef: React.MutableRefObject<any>;
    currentPriceLineRef: React.MutableRefObject<any>;
    bidLineRef: React.MutableRefObject<any>;
    askLineRef: React.MutableRefObject<any>;
    markLineRef: React.MutableRefObject<any>;
    spreadCorridorPrimitiveRef: React.MutableRefObject<SpreadCorridorPrimitive | null>;
    sweepDecayTimerRef: React.MutableRefObject<any>;
    bestBidPropRef: React.MutableRefObject<number>;
    bestAskPropRef: React.MutableRefObject<number>;
    hasLiveBboRef: React.MutableRefObject<boolean>;
    hasDirectTicksRef: React.MutableRefObject<boolean>;
    lastDirectTickAtRef: React.MutableRefObject<number>;
    lastCandleRef: React.MutableRefObject<CandlestickData | null>;
    lastTradeSideRef: React.MutableRefObject<'buy' | 'sell' | null>;
    lastPriceLineRenderedRef: React.MutableRefObject<{ price: number; side: 'buy' | 'sell' | null; title: string; lineWidth: number }>;
    lastBidPriceRenderedRef: React.MutableRefObject<number>;
    lastAskPriceRenderedRef: React.MutableRefObject<number>;
    lastMarkPriceRenderedRef: React.MutableRefObject<number>;
    lastBidLabelVisibleRef: React.MutableRefObject<boolean>;
    lastAskLabelVisibleRef: React.MutableRefObject<boolean>;
    lastMarkLabelVisibleRef: React.MutableRefObject<boolean>;
    botTradeMarkersRef: React.MutableRefObject<any[]>;
    prevPositionRef: React.MutableRefObject<boolean>;
    syncCurrentPriceLine: (price: number, side: 'buy' | 'sell', sweepLabel?: string, isSweep?: boolean) => void;
    applyLivePriceTick: (livePrice: number, trade?: { price: number; high?: number; low?: number; volume?: number; timestamp?: number; side?: 'buy' | 'sell' | null } | null) => void;
    reconcileAxisLabelCollisions: () => void;
    safeSetMarkers: () => void;
}

export function useLiveMarketLines({
    symbol,
    exchange,
    interval,
    currentPrice,
    bestBid,
    bestAsk,
    showLastPriceLine,
    showBidAsk,
    showMarkPrice,
    activePosition,
    botStatus,
    candlesReadyTick,
    candlestickSeriesRef,
    liquidationLineRef,
    currentPriceLineRef,
    bidLineRef,
    askLineRef,
    markLineRef,
    spreadCorridorPrimitiveRef,
    sweepDecayTimerRef,
    bestBidPropRef,
    bestAskPropRef,
    hasLiveBboRef,
    hasDirectTicksRef,
    lastDirectTickAtRef,
    lastCandleRef,
    lastTradeSideRef,
    lastPriceLineRenderedRef,
    lastBidPriceRenderedRef,
    lastAskPriceRenderedRef,
    lastMarkPriceRenderedRef,
    lastBidLabelVisibleRef,
    lastAskLabelVisibleRef,
    lastMarkLabelVisibleRef,
    botTradeMarkersRef,
    prevPositionRef,
    syncCurrentPriceLine,
    applyLivePriceTick,
    reconcileAxisLabelCollisions,
    safeSetMarkers,
}: UseLiveMarketLinesParams) {
    // Active Futures Position Liquidation Price Line (non-draggable exchange warning line)
    useEffect(() => {
        const series = candlestickSeriesRef.current;
        if (!series) return;

        const isFuturesSym = Boolean(symbol && symbol.includes(':'));
        const liqPrice = Number(activePosition?.liquidation_price || 0);
        const posAmt = Number(activePosition?.amount || 0);
        const posSide = String(activePosition?.side || 'none').toLowerCase();
        const shouldShow = isFuturesSym && posAmt > 0 && (posSide === 'long' || posSide === 'short') && Number.isFinite(liqPrice) && liqPrice > 0;

        if (!shouldShow) {
            if (liquidationLineRef.current) {
                try { series.removePriceLine(liquidationLineRef.current); } catch {}
                liquidationLineRef.current = null;
            }
            return;
        }

        const sideLabel = posSide === 'long' ? 'LONG' : 'SHORT';
        const levLabel = activePosition?.leverage ? ` ${activePosition.leverage}x` : '';
        const title = `💀 LIQ ${sideLabel}${levLabel}`;

        if (!liquidationLineRef.current) {
            liquidationLineRef.current = series.createPriceLine({
                price: liqPrice,
                color: '#f97316',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title,
                axisLabelColor: '#f97316',
                axisLabelTextColor: '#ffffff',
            });
        } else {
            liquidationLineRef.current.applyOptions({
                price: liqPrice,
                color: '#f97316',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title,
                axisLabelColor: '#f97316',
                axisLabelTextColor: '#ffffff',
            });
        }
    }, [activePosition, symbol, candlesReadyTick]);



    // Custom Current Price Line (toggleable via showLastPriceLine; seed/recreate on mount, symbol/timeframe change,
    // or when live ticks aren't active). While live trade ticks are actively streaming, applyLivePriceTick updates
    // this line directly at 0-lag so 200ms-throttled React currentPrice flushes can never overwrite it.
    useEffect(() => {
        const series = candlestickSeriesRef.current;
        if (!series) return;

        if (!showLastPriceLine) {
            if (sweepDecayTimerRef.current) {
                clearTimeout(sweepDecayTimerRef.current);
                sweepDecayTimerRef.current = null;
            }
            if (currentPriceLineRef.current) {
                try { series.removePriceLine(currentPriceLineRef.current); } catch {}
                currentPriceLineRef.current = null;
            }
            lastPriceLineRenderedRef.current = { price: 0, side: null, title: '', lineWidth: 1 };
            reconcileAxisLabelCollisions();
            return;
        }

        const directStreamActive =
            Boolean(currentPriceLineRef.current) &&
            hasDirectTicksRef.current &&
            (Date.now() - lastDirectTickAtRef.current) < 2500;
        if (directStreamActive) return;

        const lastCandle = lastCandleRef.current;
        const liveTick = getLatestLiveTick(symbol, exchange);
        const targetPrice =
            (lastCandle && lastCandle.close > 0)
                ? lastCandle.close
                : (liveTick && liveTick.price > 0 ? liveTick.price : currentPrice);
        if (!targetPrice || targetPrice <= 0) return;

        syncCurrentPriceLine(targetPrice, lastTradeSideRef.current);
    }, [showLastPriceLine, currentPrice, symbol, exchange, interval, candlesReadyTick, syncCurrentPriceLine, reconcileAxisLabelCollisions]);

    const syncBidAskLine = useCallback((
        ref: React.MutableRefObject<any>,
        lastRenderedRef: React.MutableRefObject<number>,
        price: number,
        color: string,
        title: string,
        visible: boolean
    ) => {
        const series = candlestickSeriesRef.current;
        if (!series) return;
        try {
            if (!visible || !Number.isFinite(price) || price <= 0) {
                if (ref.current) {
                    series.removePriceLine(ref.current);
                    ref.current = null;
                    lastRenderedRef.current = 0;
                }
                return;
            }
            if (!ref.current) {
                ref.current = series.createPriceLine({
                    price,
                    color,
                    lineWidth: 1,
                    lineStyle: 2, // Dashed
                    axisLabelVisible: true,
                    title, // Shows 'BID' or 'ASK'
                    axisLabelColor: color,
                    axisLabelTextColor: '#ffffff',
                });
                lastRenderedRef.current = price;
            } else if (lastRenderedRef.current !== price) {
                ref.current.applyOptions({ price });
                lastRenderedRef.current = price;
            }
        } catch {
            ref.current = null;
            lastRenderedRef.current = 0;
        }
    }, []);

    // Best Bid / Best Ask lines + Spread Corridor Primitive — driven continuously by subscribeLiveBbo
    // (same unified rAF frame cadence as live trade ticks). Intentionally excludes bestBid/bestAsk/currentPrice
    // from deps so throttled React flushes NEVER tear down BBO or overwrite live lines with stale props.
    useEffect(() => {
        if (!candlestickSeriesRef.current) return;

        if (!showBidAsk) {
            hasLiveBboRef.current = false;
            lastBidLabelVisibleRef.current = true;
            lastAskLabelVisibleRef.current = true;
            spreadCorridorPrimitiveRef.current?.setVisible(false);
            spreadCorridorPrimitiveRef.current?.clear();
            syncBidAskLine(bidLineRef, lastBidPriceRenderedRef, 0, '#16a34a', 'BID', false);
            syncBidAskLine(askLineRef, lastAskPriceRenderedRef, 0, '#dc2626', 'ASK', false);
            reconcileAxisLabelCollisions();
            return;
        }

        spreadCorridorPrimitiveRef.current?.setVisible(true);
        hasLiveBboRef.current = false;
        lastBidLabelVisibleRef.current = true;
        lastAskLabelVisibleRef.current = true;
        const cachedBbo = getLatestLiveBbo(symbol, exchange);
        if (cachedBbo && cachedBbo.bestBid > 0 && cachedBbo.bestAsk > 0) {
            hasLiveBboRef.current = true;
            syncBidAskLine(bidLineRef, lastBidPriceRenderedRef, cachedBbo.bestBid, '#16a34a', 'BID', true);
            syncBidAskLine(askLineRef, lastAskPriceRenderedRef, cachedBbo.bestAsk, '#dc2626', 'ASK', true);
            spreadCorridorPrimitiveRef.current?.updateSpread(
                cachedBbo.bestBid,
                cachedBbo.bestAsk,
                cachedBbo.bidQty || 0,
                cachedBbo.askQty || 0
            );
            reconcileAxisLabelCollisions();
        } else {
            if (bestBidPropRef.current > 0) {
                syncBidAskLine(bidLineRef, lastBidPriceRenderedRef, bestBidPropRef.current, '#16a34a', 'BID', true);
            }
            if (bestAskPropRef.current > 0) {
                syncBidAskLine(askLineRef, lastAskPriceRenderedRef, bestAskPropRef.current, '#dc2626', 'ASK', true);
            }
            if (bestBidPropRef.current > 0 && bestAskPropRef.current >= bestBidPropRef.current) {
                spreadCorridorPrimitiveRef.current?.updateSpread(bestBidPropRef.current, bestAskPropRef.current, 0, 0);
            }
            reconcileAxisLabelCollisions();
        }

        const unsubBbo = subscribeLiveBbo(symbol, exchange, ({ bestBid: liveB, bestAsk: liveA, bidQty, askQty }) => {
            hasLiveBboRef.current = true;
            syncBidAskLine(bidLineRef, lastBidPriceRenderedRef, liveB, '#16a34a', 'BID', true);
            syncBidAskLine(askLineRef, lastAskPriceRenderedRef, liveA, '#dc2626', 'ASK', true);
            spreadCorridorPrimitiveRef.current?.updateSpread(liveB, liveA, bidQty || 0, askQty || 0);
            reconcileAxisLabelCollisions();
        });
        return () => unsubBbo();
    }, [showBidAsk, symbol, exchange, interval, candlesReadyTick, syncBidAskLine, reconcileAxisLabelCollisions]);

    // One-time initial seed from React bestBid/bestAsk props ONLY while waiting for the very first live WS BBO frame
    useEffect(() => {
        if (!showBidAsk || hasLiveBboRef.current || !candlestickSeriesRef.current) return;
        if (bestBid > 0) {
            syncBidAskLine(bidLineRef, lastBidPriceRenderedRef, bestBid, '#16a34a', 'BID', true);
        }
        if (bestAsk > 0) {
            syncBidAskLine(askLineRef, lastAskPriceRenderedRef, bestAsk, '#dc2626', 'ASK', true);
        }
        if (bestBid > 0 && bestAsk >= bestBid) {
            spreadCorridorPrimitiveRef.current?.updateSpread(bestBid, bestAsk, 0, 0);
        }
        reconcileAxisLabelCollisions();
    }, [showBidAsk, bestBid, bestAsk, syncBidAskLine, reconcileAxisLabelCollisions]);

    // Futures Mark Price line (purple dashed, driven by @markPrice@1s in shared liveMarketHub)
    useEffect(() => {
        const series = candlestickSeriesRef.current;
        if (!series) return;

        const isFutures = symbol.includes(':');
        const removeMarkLine = () => {
            if (markLineRef.current) {
                try { series.removePriceLine(markLineRef.current); } catch {}
                markLineRef.current = null;
            }
            lastMarkPriceRenderedRef.current = 0;
            lastMarkLabelVisibleRef.current = true;
        };

        if (!showMarkPrice || !isFutures) {
            removeMarkLine();
            return;
        }

        const applyMark = (markPrice: number) => {
            if (!candlestickSeriesRef.current || !Number.isFinite(markPrice) || markPrice <= 0) return;
            try {
                if (!markLineRef.current) {
                    markLineRef.current = candlestickSeriesRef.current.createPriceLine({
                        price: markPrice,
                        color: '#a855f7',
                        lineWidth: 1,
                        lineStyle: LineStyle.Dashed,
                        axisLabelVisible: true,
                        title: 'MARK',
                        axisLabelColor: '#9333ea',
                        axisLabelTextColor: '#ffffff',
                    });
                    lastMarkPriceRenderedRef.current = markPrice;
                    lastMarkLabelVisibleRef.current = true;
                } else if (lastMarkPriceRenderedRef.current !== markPrice) {
                    markLineRef.current.applyOptions({ price: markPrice });
                    lastMarkPriceRenderedRef.current = markPrice;
                }
                reconcileAxisLabelCollisions();
            } catch {
                markLineRef.current = null;
                lastMarkPriceRenderedRef.current = 0;
            }
        };

        const cachedMark = getLatestMarkPrice(symbol, exchange);
        if (cachedMark && cachedMark.markPrice > 0) {
            applyMark(cachedMark.markPrice);
        }

        const unsubMark = subscribeLiveMarkPrice(symbol, exchange, ({ markPrice }) => {
            applyMark(markPrice);
        });

        return () => {
            unsubMark();
        };
    }, [showMarkPrice, symbol, exchange, interval, candlesReadyTick, reconcileAxisLabelCollisions]);

    // Docked L2 DOM hover price preview line (zero React re-renders via CustomEvent)
    useEffect(() => {
        const series = candlestickSeriesRef.current;
        if (!series || typeof window === 'undefined') return;
        let domHoverLine: IPriceLine | null = null;
        let lastPrice = 0;
        let lastSide: 'buy' | 'sell' | null = null;

        const clearLine = () => {
            if (domHoverLine && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(domHoverLine); } catch {}
            }
            domHoverLine = null;
            lastPrice = 0;
            lastSide = null;
        };

        const handleDomHover = (ev: Event) => {
            const detail = (ev as CustomEvent<{ symbol?: string; price?: number | null; side?: 'buy' | 'sell' }>).detail;
            if (!detail || (detail.symbol && detail.symbol !== symbol)) return;
            const px = Number(detail.price || 0);
            const side = detail.side === 'sell' ? 'sell' : 'buy';
            if (!Number.isFinite(px) || px <= 0 || !candlestickSeriesRef.current) {
                clearLine();
                return;
            }
            if (domHoverLine && lastPrice === px && lastSide === side) return;
            const color = side === 'buy' ? 'rgba(16, 185, 129, 0.9)' : 'rgba(244, 63, 94, 0.9)';
            const labelBg = side === 'buy' ? '#059669' : '#e11d48';
            const title = side === 'buy' ? 'DOM BID' : 'DOM ASK';
            try {
                if (!domHoverLine) {
                    domHoverLine = candlestickSeriesRef.current.createPriceLine({
                        price: px,
                        color,
                        lineWidth: 1,
                        lineStyle: LineStyle.Dashed,
                        axisLabelVisible: true,
                        title,
                        axisLabelColor: labelBg,
                        axisLabelTextColor: '#ffffff',
                    });
                } else {
                    domHoverLine.applyOptions({
                        price: px,
                        color,
                        title,
                        axisLabelColor: labelBg,
                    });
                }
                lastPrice = px;
                lastSide = side;
            } catch {
                clearLine();
            }
        };

        window.addEventListener('cosmo:dom-hover-price', handleDomHover as EventListener);
        return () => {
            window.removeEventListener('cosmo:dom-hover-price', handleDomHover as EventListener);
            clearLine();
        };
    }, [symbol, interval, candlesReadyTick]);

    // Update Trade & Absorption Markers
    useEffect(() => {
        if (!botStatus || !candlestickSeriesRef.current || !lastCandleRef.current) return;

        const isPositionOpen = botStatus.position;
        const wasPositionOpen = prevPositionRef.current;
        let markersChanged = false;

        // 1. Position Markers (BUY/SELL)
        if (isPositionOpen && !wasPositionOpen) {
            botTradeMarkersRef.current.push({
                time: lastCandleRef.current.time,
                position: 'belowBar',
                color: '#f59e0b',
                shape: 'arrowUp',
                text: 'BOT ENTRY',
            });
            markersChanged = true;
        } else if (!isPositionOpen && wasPositionOpen) {
            botTradeMarkersRef.current.push({
                time: lastCandleRef.current.time,
                position: 'aboveBar',
                color: '#3b82f6',
                shape: 'arrowDown',
                text: 'BOT CLOSE',
            });
            markersChanged = true;
        }

        // 2. Absorption Markers (CVD Confirmation)
        if (botStatus.is_absorbing) {
            // Only add if not recently added for the same candle to avoid spam
            const lastMarker = botTradeMarkersRef.current[botTradeMarkersRef.current.length - 1];
            if (!lastMarker || lastMarker.time !== lastCandleRef.current.time || lastMarker.text !== 'ABSORPTION') {
                botTradeMarkersRef.current.push({
                    time: lastCandleRef.current.time,
                    position: 'inBar',
                    color: '#f59e0b',
                    shape: 'circle',
                    text: 'ABSORPTION',
                });
                markersChanged = true;
            }
        }

        if (markersChanged) {
            botTradeMarkersRef.current.sort((a, b) => a.time - b.time);
            if (botTradeMarkersRef.current.length > 100) {
                botTradeMarkersRef.current = botTradeMarkersRef.current.slice(-100);
            }
            safeSetMarkers();
        }

        prevPositionRef.current = isPositionOpen;
    }, [botStatus]);
}
