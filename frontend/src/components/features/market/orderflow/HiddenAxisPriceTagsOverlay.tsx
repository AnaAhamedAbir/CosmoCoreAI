import React, { useEffect, useLayoutEffect, useRef } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import {
    getLatestLiveBbo,
    getLatestLiveTick,
    getLatestMarkPrice,
    subscribeLiveBbo,
    subscribeLiveMarkPrice,
    subscribeLiveTradeTicks,
} from '@/hooks/useLevel2MarketData';
import { formatOrderFlowCountdown } from './CandleCountdown';
import { formatDisplayPrice } from './orderFlowHelpers';
import { isThermalGuardActive } from '@/utils/deviceProfile';

export interface HiddenAxisPriceTagsOverlayProps {
    visible: boolean;
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    containerRef: React.RefObject<HTMLDivElement | null>;
    symbol: string;
    exchange: string;
    interval: string;
    currentPrice: number;
    bestBid: number;
    bestAsk: number;
    showLastPriceLine: boolean;
    showBidAsk: boolean;
    showMarkPrice: boolean;
    lastCandleRef: React.MutableRefObject<any>;
    lastTradeSideRef: React.MutableRefObject<'buy' | 'sell' | null>;
    candlesReadyTick: number;
}

interface TagRenderRow {
    el: HTMLDivElement;
    rawY: number;
    height: number;
    priority: number;
}

/**
 * Zero-lag right-edge floating price tags used when the right price-scale column
 * is hidden on Mobile (`Hide $`). Keeps Last Price, BBO (BID/ASK), Mark Price,
 * and Candle Close Countdown accurately aligned to candle price levels without
 * showing the full price-range column.
 */
export const HiddenAxisPriceTagsOverlay: React.FC<HiddenAxisPriceTagsOverlayProps> = React.memo(
    ({
        visible,
        chart,
        series,
        containerRef,
        symbol,
        exchange,
        interval,
        currentPrice,
        bestBid,
        bestAsk,
        showLastPriceLine,
        showBidAsk,
        showMarkPrice,
        lastCandleRef,
        lastTradeSideRef,
        candlesReadyTick,
    }) => {
        const lastElRef = useRef<HTMLDivElement>(null);
        const lastPriceTextRef = useRef<HTMLSpanElement>(null);
        const lastCountdownElRef = useRef<HTMLDivElement>(null);
        const standaloneCountdownElRef = useRef<HTMLDivElement>(null);
        const bidElRef = useRef<HTMLDivElement>(null);
        const askElRef = useRef<HTMLDivElement>(null);
        const markElRef = useRef<HTMLDivElement>(null);

        const lastPriceRef = useRef<number>(currentPrice > 0 ? currentPrice : 0);
        const lastSideRef = useRef<'buy' | 'sell'>(lastTradeSideRef.current === 'sell' ? 'sell' : 'buy');
        const bidPriceRef = useRef<number>(bestBid > 0 ? bestBid : 0);
        const askPriceRef = useRef<number>(bestAsk > 0 ? bestAsk : 0);
        const markPriceRef = useRef<number>(0);
        const lastWsTickAtRef = useRef<number>(0);
        const lastWsBboAtRef = useRef<number>(0);

        const showLastRef = useRef(showLastPriceLine);
        showLastRef.current = showLastPriceLine;
        const showBidAskRef = useRef(showBidAsk);
        showBidAskRef.current = showBidAsk;
        const showMarkRef = useRef(showMarkPrice);
        showMarkRef.current = showMarkPrice;
        const isFuturesRef = useRef(Boolean(symbol && symbol.includes(':')));
        isFuturesRef.current = Boolean(symbol && symbol.includes(':'));
        const intervalRef = useRef(interval);
        intervalRef.current = interval;
        const seriesRef = useRef(series);
        seriesRef.current = series;
        const containerHeightRef = useRef<number>(320);
        const lastDomCacheRef = useRef<{
            lastTransform?: string;
            lastBg?: string;
            lastText?: string;
            lastCdBg?: string;
            lastCdColor?: string;
            lastCdText?: string;
            standaloneTransform?: string;
            standaloneBg?: string;
            standaloneColor?: string;
            standaloneText?: string;
            askTransform?: string;
            askText?: string;
            bidTransform?: string;
            bidText?: string;
            markTransform?: string;
            markText?: string;
        }>({});

        const hideEl = (el: HTMLDivElement | null) => {
            if (el && el.style.visibility !== 'hidden') {
                el.style.opacity = '0';
                el.style.visibility = 'hidden';
            }
        };

        const renderTagsRef = useRef<() => void>(() => {});
        renderTagsRef.current = () => {
            const activeSeries = seriesRef.current;
            const lastEl = lastElRef.current;
            const lastPriceTextEl = lastPriceTextRef.current;
            const lastCountdownEl = lastCountdownElRef.current;
            const standaloneCountdownEl = standaloneCountdownElRef.current;
            const bidEl = bidElRef.current;
            const askEl = askElRef.current;
            const markEl = markElRef.current;

            if (!visible || !activeSeries) {
                hideEl(lastEl);
                hideEl(standaloneCountdownEl);
                hideEl(bidEl);
                hideEl(askEl);
                hideEl(markEl);
                return;
            }

            const paneH = containerHeightRef.current || containerRef.current?.clientHeight || 320;
            const minTopY = 36; // Clear top-right "Price" unhide edge chip
            const maxBottomY = Math.max(minTopY + 34, paneH - 28); // Clear bottom time axis

            const rows: TagRenderRow[] = [];

            const liveCandle = lastCandleRef.current;
            const liveCandleClose =
                liveCandle && Number.isFinite(Number(liveCandle.close)) ? Number(liveCandle.close) : 0;
            const anchorLastPx =
                lastPriceRef.current > 0
                    ? lastPriceRef.current
                    : liveCandleClose > 0
                      ? liveCandleClose
                      : 0;
            const candleStartSec =
                liveCandle && Number.isFinite(Number(liveCandle.time)) ? Number(liveCandle.time) : null;
            const countdown = formatOrderFlowCountdown(candleStartSec, intervalRef.current, Date.now());
            const isSell = lastSideRef.current === 'sell';

            const toCoord = (px: number): number | null => {
                if (!Number.isFinite(px) || px <= 0) return null;
                try {
                    const y = activeSeries.priceToCoordinate(px as any);
                    if (y === null || y === undefined || !Number.isFinite(Number(y))) return null;
                    return Number(y);
                } catch {
                    return null;
                }
            };

            // 1. LAST PRICE + STACKED COUNTDOWN (or standalone countdown if Last Line hidden)
            const domCache = lastDomCacheRef.current;
            if (showLastRef.current && anchorLastPx > 0 && lastEl && lastPriceTextEl && lastCountdownEl) {
                const y = toCoord(anchorLastPx);
                if (y !== null) {
                    const bg = isSell ? '#dc2626' : '#16a34a';
                    const cdBg = countdown.urgent ? '#b45309' : isSell ? '#991b1b' : '#166534';
                    const cdColor = countdown.urgent ? '#fef3c7' : '#ffffff';
                    const pxText = formatDisplayPrice(anchorLastPx);
                    const cdText = countdown.text || '--:--';
                    if (domCache.lastBg !== bg) {
                        lastEl.style.backgroundColor = bg;
                        domCache.lastBg = bg;
                    }
                    if (domCache.lastText !== pxText) {
                        lastPriceTextEl.textContent = pxText;
                        domCache.lastText = pxText;
                    }
                    if (domCache.lastCdBg !== cdBg) {
                        lastCountdownEl.style.backgroundColor = cdBg;
                        domCache.lastCdBg = cdBg;
                    }
                    if (domCache.lastCdColor !== cdColor) {
                        lastCountdownEl.style.color = cdColor;
                        domCache.lastCdColor = cdColor;
                    }
                    if (domCache.lastCdText !== cdText) {
                        lastCountdownEl.textContent = cdText;
                        domCache.lastCdText = cdText;
                    }
                    rows.push({ el: lastEl, rawY: y, height: 30, priority: 3 });
                } else {
                    hideEl(lastEl);
                }
                hideEl(standaloneCountdownEl);
            } else {
                hideEl(lastEl);
                if (anchorLastPx > 0 && standaloneCountdownEl && countdown.text) {
                    const y = toCoord(anchorLastPx);
                    if (y !== null) {
                        const sBg = countdown.urgent ? '#b45309' : isSell ? '#991b1b' : '#166534';
                        const sColor = countdown.urgent ? '#fef3c7' : '#ffffff';
                        if (domCache.standaloneBg !== sBg) {
                            standaloneCountdownEl.style.backgroundColor = sBg;
                            domCache.standaloneBg = sBg;
                        }
                        if (domCache.standaloneColor !== sColor) {
                            standaloneCountdownEl.style.color = sColor;
                            domCache.standaloneColor = sColor;
                        }
                        if (domCache.standaloneText !== countdown.text) {
                            standaloneCountdownEl.textContent = countdown.text;
                            domCache.standaloneText = countdown.text;
                        }
                        rows.push({ el: standaloneCountdownEl, rawY: y, height: 16, priority: 3 });
                    } else {
                        hideEl(standaloneCountdownEl);
                    }
                } else {
                    hideEl(standaloneCountdownEl);
                }
            }

            // 2. ASK TAG
            if (showBidAskRef.current && askPriceRef.current > 0 && askEl) {
                const y = toCoord(askPriceRef.current);
                if (y !== null) {
                    const askTxt = `A ${formatDisplayPrice(askPriceRef.current)}`;
                    if (domCache.askText !== askTxt) {
                        askEl.textContent = askTxt;
                        domCache.askText = askTxt;
                    }
                    rows.push({ el: askEl, rawY: y, height: 16, priority: 2 });
                } else {
                    hideEl(askEl);
                }
            } else {
                hideEl(askEl);
            }

            // 3. BID TAG
            if (showBidAskRef.current && bidPriceRef.current > 0 && bidEl) {
                const y = toCoord(bidPriceRef.current);
                if (y !== null) {
                    const bidTxt = `B ${formatDisplayPrice(bidPriceRef.current)}`;
                    if (domCache.bidText !== bidTxt) {
                        bidEl.textContent = bidTxt;
                        domCache.bidText = bidTxt;
                    }
                    rows.push({ el: bidEl, rawY: y, height: 16, priority: 2 });
                } else {
                    hideEl(bidEl);
                }
            } else {
                hideEl(bidEl);
            }

            // 4. MARK PRICE TAG (Futures only)
            if (showMarkRef.current && isFuturesRef.current && markPriceRef.current > 0 && markEl) {
                const y = toCoord(markPriceRef.current);
                if (y !== null) {
                    const markTxt = `M ${formatDisplayPrice(markPriceRef.current)}`;
                    if (domCache.markText !== markTxt) {
                        markEl.textContent = markTxt;
                        domCache.markText = markTxt;
                    }
                    rows.push({ el: markEl, rawY: y, height: 16, priority: 1 });
                } else {
                    hideEl(markEl);
                }
            } else {
                hideEl(markEl);
            }

            if (rows.length === 0) return;

            // Sort top-to-bottom and resolve vertical overlaps cleanly
            rows.sort((a, b) => a.rawY - b.rawY || b.priority - a.priority);
            const GAP = 2;
            const placed: Array<{ row: TagRenderRow; centerY: number }> = rows.map((row) => {
                const half = row.height / 2;
                const clamped = Math.max(minTopY + half, Math.min(maxBottomY - half, row.rawY));
                return { row, centerY: clamped };
            });

            // Forward pass: push overlapping lower tags down
            for (let i = 1; i < placed.length; i++) {
                const prev = placed[i - 1];
                const cur = placed[i];
                const minDist = (prev.row.height + cur.row.height) / 2 + GAP;
                if (cur.centerY - prev.centerY < minDist) {
                    cur.centerY = prev.centerY + minDist;
                }
            }

            // Clamp bottom & backward pass: push overlapping upper tags up
            const lastItem = placed[placed.length - 1];
            const lastMax = maxBottomY - lastItem.row.height / 2;
            if (lastItem.centerY > lastMax) {
                lastItem.centerY = lastMax;
                for (let i = placed.length - 2; i >= 0; i--) {
                    const next = placed[i + 1];
                    const cur = placed[i];
                    const minDist = (cur.row.height + next.row.height) / 2 + GAP;
                    if (next.centerY - cur.centerY < minDist) {
                        cur.centerY = Math.max(minTopY + cur.row.height / 2, next.centerY - minDist);
                    }
                }
            }

            for (const item of placed) {
                const topPx = Math.round(item.centerY - item.row.height / 2);
                const nextTransform = `translate3d(0, ${topPx}px, 0)`;
                if (item.row.el.style.transform !== nextTransform) {
                    item.row.el.style.transform = nextTransform;
                }
                if (item.row.el.style.visibility !== 'visible') {
                    item.row.el.style.visibility = 'visible';
                    item.row.el.style.opacity = '1';
                }
            }
        };

        // Sync fallback props without fighting live WS feeds
        useEffect(() => {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (currentPrice > 0 && (lastPriceRef.current <= 0 || now - lastWsTickAtRef.current > 2500)) {
                lastPriceRef.current = currentPrice;
            }
            if (bestBid > 0 && (bidPriceRef.current <= 0 || now - lastWsBboAtRef.current > 2500)) {
                bidPriceRef.current = bestBid;
            }
            if (bestAsk > 0 && (askPriceRef.current <= 0 || now - lastWsBboAtRef.current > 2500)) {
                askPriceRef.current = bestAsk;
            }
            if (visible) {
                renderTagsRef.current();
            }
        }, [visible, currentPrice, bestBid, bestAsk, showLastPriceLine, showBidAsk, showMarkPrice, candlesReadyTick]);

        // Seed cached values on symbol/exchange change
        useEffect(() => {
            lastWsTickAtRef.current = 0;
            lastWsBboAtRef.current = 0;
            const liveTick = getLatestLiveTick(symbol, exchange);
            lastPriceRef.current = liveTick?.price && liveTick.price > 0 ? liveTick.price : currentPrice > 0 ? currentPrice : 0;
            lastSideRef.current =
                liveTick?.side === 'sell' || liveTick?.isBuyerMaker
                    ? 'sell'
                    : lastTradeSideRef.current === 'sell'
                      ? 'sell'
                      : 'buy';
            const liveBbo = getLatestLiveBbo(symbol, exchange);
            bidPriceRef.current = liveBbo?.bestBid && liveBbo.bestBid > 0 ? liveBbo.bestBid : bestBid > 0 ? bestBid : 0;
            askPriceRef.current = liveBbo?.bestAsk && liveBbo.bestAsk > 0 ? liveBbo.bestAsk : bestAsk > 0 ? bestAsk : 0;
            const liveMark = getLatestMarkPrice(symbol, exchange);
            markPriceRef.current = liveMark?.markPrice && liveMark.markPrice > 0 ? liveMark.markPrice : 0;
            if (visible) {
                renderTagsRef.current();
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [symbol, exchange, interval, visible]);

        // Live WebSocket feeds + chart scroll/zoom/resize + 250ms countdown ticker
        useEffect(() => {
            if (!visible || !chart || !series) return;

            const el = containerRef.current;
            const syncSize = () => {
                if (el) {
                    containerHeightRef.current = el.clientHeight || 320;
                }
                renderTagsRef.current();
            };
            syncSize();

            let ro: ResizeObserver | null = null;
            if (el && typeof ResizeObserver !== 'undefined') {
                ro = new ResizeObserver(syncSize);
                ro.observe(el);
            }

            let rafId: number | null = null;
            const scheduleRender = () => {
                if (rafId !== null) return;
                rafId = requestAnimationFrame(() => {
                    rafId = null;
                    renderTagsRef.current();
                });
            };

            const unsubTick = subscribeLiveTradeTicks(symbol, exchange, (tick) => {
                if (tick && Number.isFinite(tick.price) && tick.price > 0) {
                    lastWsTickAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
                    lastPriceRef.current = tick.price;
                    lastSideRef.current = tick.side === 'sell' || tick.isBuyerMaker ? 'sell' : 'buy';
                    scheduleRender();
                }
            });

            const unsubBbo = subscribeLiveBbo(symbol, exchange, ({ bestBid: liveB, bestAsk: liveA }) => {
                lastWsBboAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
                if (Number.isFinite(liveB) && liveB > 0) bidPriceRef.current = liveB;
                if (Number.isFinite(liveA) && liveA > 0) askPriceRef.current = liveA;
                scheduleRender();
            });

            const unsubMark = symbol.includes(':')
                ? subscribeLiveMarkPrice(symbol, exchange, ({ markPrice }) => {
                      if (Number.isFinite(markPrice) && markPrice > 0) {
                          markPriceRef.current = markPrice;
                          scheduleRender();
                      }
                  })
                : () => {};

            const ts = chart.timeScale();
            ts.subscribeVisibleLogicalRangeChange(scheduleRender);
            ts.subscribeSizeChange(syncSize);
            el?.addEventListener('wheel', scheduleRender, { passive: true });
            el?.addEventListener('touchmove', scheduleRender, { passive: true });
            el?.addEventListener('touchend', scheduleRender, { passive: true });
            el?.addEventListener('pointermove', scheduleRender, { passive: true });
            el?.addEventListener('pointerup', scheduleRender, { passive: true });

            const countdownTimer = window.setInterval(() => {
                if (!document.hidden) renderTagsRef.current();
            }, isThermalGuardActive() ? 1000 : 250);

            return () => {
                if (rafId !== null) cancelAnimationFrame(rafId);
                window.clearInterval(countdownTimer);
                ro?.disconnect();
                unsubTick();
                unsubBbo();
                unsubMark();
                try {
                    ts.unsubscribeVisibleLogicalRangeChange(scheduleRender);
                    ts.unsubscribeSizeChange(syncSize);
                } catch {}
                el?.removeEventListener('wheel', scheduleRender);
                el?.removeEventListener('touchmove', scheduleRender);
                el?.removeEventListener('touchend', scheduleRender);
                el?.removeEventListener('pointermove', scheduleRender);
                el?.removeEventListener('pointerup', scheduleRender);
            };
        }, [visible, chart, series, containerRef, symbol, exchange, candlesReadyTick]);

        useLayoutEffect(() => {
            if (visible) {
                renderTagsRef.current();
            }
        }, [visible, showLastPriceLine, showBidAsk, showMarkPrice, candlesReadyTick]);

        if (!visible) return null;

        const thermalGuard = isThermalGuardActive();
        const baseSingleTagClass =
            `absolute top-0 right-0 z-[25] pointer-events-none select-none h-[16px] px-1.5 rounded-l-[4px] flex items-center text-[9px] font-mono font-bold tabular-nums text-white shadow-sm leading-none whitespace-nowrap ${thermalGuard ? '' : 'will-change-transform'}`;

        return (
            <div className="pointer-events-none absolute inset-0 overflow-hidden z-[25]">
                {/* Last Price + Stacked Candle Close Countdown */}
                <div
                    ref={lastElRef}
                    style={{ opacity: 0, visibility: 'hidden' }}
                    className={`absolute top-0 right-0 z-[27] pointer-events-none select-none rounded-l-[4px] overflow-hidden shadow-md ${thermalGuard ? '' : 'will-change-transform'}`}
                >
                    <div className="h-[16px] px-1.5 flex items-center justify-end text-[9px] font-mono font-extrabold tabular-nums text-white leading-none whitespace-nowrap">
                        <span ref={lastPriceTextRef} />
                    </div>
                    <div
                        ref={lastCountdownElRef}
                        className="h-[14px] px-1.5 flex items-center justify-center text-[8.5px] font-mono font-bold tabular-nums text-white leading-none whitespace-nowrap border-t border-white/15"
                    />
                </div>

                {/* Standalone Candle Countdown (when Last Line is toggled OFF) */}
                <div
                    ref={standaloneCountdownElRef}
                    style={{ opacity: 0, visibility: 'hidden' }}
                    className={`${baseSingleTagClass} z-[27]`}
                />

                {/* Best Ask (BBO) */}
                <div
                    ref={askElRef}
                    style={{ opacity: 0, visibility: 'hidden', backgroundColor: '#dc2626' }}
                    className={baseSingleTagClass}
                />

                {/* Best Bid (BBO) */}
                <div
                    ref={bidElRef}
                    style={{ opacity: 0, visibility: 'hidden', backgroundColor: '#16a34a' }}
                    className={baseSingleTagClass}
                />

                {/* Futures Mark Price */}
                <div
                    ref={markElRef}
                    style={{ opacity: 0, visibility: 'hidden', backgroundColor: '#9333ea' }}
                    className={baseSingleTagClass}
                />
            </div>
        );
    }
);
