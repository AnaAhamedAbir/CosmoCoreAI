import React, { useEffect, useRef } from 'react';
import { LineStyle, type ISeriesApi } from 'lightweight-charts';
import { formatDisplayPrice } from '../orderFlowHelpers';

export interface UseWallAndBotLinesParams {
    chartRef: React.MutableRefObject<any>;
    candlestickSeriesRef: React.MutableRefObject<ISeriesApi<'Candlestick'> | null>;
    wallLinesRef: React.MutableRefObject<Map<string, any>>;
    mlSlLineRef: React.MutableRefObject<any>;
    mlTpLineRef: React.MutableRefObject<any>;
    walls: { price: number; type: 'buy' | 'sell'; size?: number }[];
    botStatus: any;
    mlSetup: any;
    symbol: string;
    isThermalGuard: boolean;
}

export function useWallAndBotLines({
    chartRef,
    candlestickSeriesRef,
    wallLinesRef,
    mlSlLineRef,
    mlTpLineRef,
    walls,
    botStatus,
    mlSetup,
    symbol,
    isThermalGuard,
}: UseWallAndBotLinesParams) {
    // Update horizontal price lines for walls intelligently without blindly clearing
    const lastWallLinesSyncRef = useRef<number>(0);
    useEffect(() => {
        if (!candlestickSeriesRef.current || !chartRef.current) return;

        const syncWallAndBotLines = () => {
            if (!candlestickSeriesRef.current || !chartRef.current) return;
            const currentLineKeys = new Set<string>();

            // On mobile/tablet thermal guard, cap to top 16 largest walls to prevent canvas PriceLine overdraw;
            // on desktop PCs, render all walls with zero cap.
            const wallsToRender = (isThermalGuard && walls.length > 16)
                ? [...walls].sort((a, b) => (b.size ?? 0) - (a.size ?? 0)).slice(0, 16)
                : walls;

            // 1. Process Order Book Walls
            wallsToRender.forEach(wall => {
                const key = `wall-${wall.type}-${wall.price}`;
                currentLineKeys.add(key);

                const isBuy = wall.type === 'buy';
                const wallVolume = wall.size ?? 0;
                const showLabel = wallVolume >= 5_000_000;

                if (!wallLinesRef.current.has(key)) {
                    // Create new line
                    const priceLine = candlestickSeriesRef.current?.createPriceLine({
                        price: wall.price,
                        color: isBuy ? 'rgba(34, 197, 94, 0.45)' : 'rgba(239, 68, 68, 0.45)',
                        lineWidth: 1,
                        lineStyle: 1, // Dotted
                        axisLabelVisible: showLabel,
                        title: showLabel ? `${(wallVolume / 1_000_000).toFixed(1)}M` : '',
                    });
                    if (priceLine) wallLinesRef.current.set(key, priceLine);
                } else {
                    // Update label visibility on existing line (e.g. after volume threshold change)
                    const existingLine = wallLinesRef.current.get(key);
                    existingLine?.applyOptions({
                        axisLabelVisible: showLabel,
                        title: showLabel ? `${(wallVolume / 1_000_000).toFixed(1)}M` : '',
                    });
                }
            });

            // 2. Process Bot Status Lines
            if (botStatus && botStatus.position) {
                if (botStatus.entry_price && botStatus.entry_price > 0) {
                    const epKey = 'bot-entry';
                    currentLineKeys.add(epKey);
                    if (!wallLinesRef.current.has(epKey)) {
                        const epLine = candlestickSeriesRef.current?.createPriceLine({
                            price: botStatus.entry_price,
                            color: '#f59e0b', // Golden
                            lineWidth: 1,
                            lineStyle: LineStyle.Solid,
                            axisLabelVisible: true,
                            title: 'BOT ENTRY',
                        });
                        if (epLine) wallLinesRef.current.set(epKey, epLine);
                    } else {
                        // Update price if trailing/changed
                        const line = wallLinesRef.current.get(epKey);
                        line.applyOptions({ price: botStatus.entry_price, lineWidth: 1, lineStyle: LineStyle.Solid });
                    }
                }

                if (botStatus.tp_price && botStatus.tp_price > 0) {
                    const tpKey = 'bot-tp';
                    currentLineKeys.add(tpKey);
                    if (!wallLinesRef.current.has(tpKey)) {
                        const tpLine = candlestickSeriesRef.current?.createPriceLine({
                            price: botStatus.tp_price,
                            color: '#22c55e', // Green
                            lineWidth: 1,
                            lineStyle: LineStyle.Solid, // Plain Solid Line
                            axisLabelVisible: true,
                            title: 'BOT TP',
                        });
                        if (tpLine) wallLinesRef.current.set(tpKey, tpLine);
                    } else {
                        const line = wallLinesRef.current.get(tpKey);
                        line.applyOptions({ price: botStatus.tp_price, lineWidth: 1, lineStyle: LineStyle.Solid });
                    }
                }

                if (botStatus.sl_price && botStatus.sl_price > 0) {
                    const slKey = 'bot-sl';
                    currentLineKeys.add(slKey);
                    if (!wallLinesRef.current.has(slKey)) {
                        const slLine = candlestickSeriesRef.current?.createPriceLine({
                            price: botStatus.sl_price,
                            color: '#ef4444', // Red
                            lineWidth: 1,
                            lineStyle: LineStyle.Solid, // Plain Solid Line
                            axisLabelVisible: true,
                            title: 'BOT TSL',
                        });
                        if (slLine) wallLinesRef.current.set(slKey, slLine);
                    } else {
                        const line = wallLinesRef.current.get(slKey);
                        line.applyOptions({ price: botStatus.sl_price, lineWidth: 1, lineStyle: LineStyle.Solid });
                    }
                }
            }

            // 3. Cleanup Stale Lines (Lines that exist in Map but aren't in currentLineKeys)
            for (const [key, line] of wallLinesRef.current.entries()) {
                // Ignore order lines, they are managed by the next useEffect
                if (key.startsWith('order-')) continue;

                if (!currentLineKeys.has(key)) {
                    try {
                        candlestickSeriesRef.current?.removePriceLine(line);
                    } catch (e) {
                        // Ignore errors if line was already removed internally
                    }
                    wallLinesRef.current.delete(key);
                }
            }
        };

        if (!isThermalGuard) {
            syncWallAndBotLines();
            return;
        }

        const now = Date.now();
        const elapsed = now - lastWallLinesSyncRef.current;
        if (elapsed >= 1000) {
            lastWallLinesSyncRef.current = now;
            syncWallAndBotLines();
            return;
        }
        const timer = setTimeout(() => {
            lastWallLinesSyncRef.current = Date.now();
            syncWallAndBotLines();
        }, 1000 - elapsed);
        return () => clearTimeout(timer);
    }, [walls, botStatus, isThermalGuard]);

    // ML Setup Ghost Lines
    useEffect(() => {
        if (!candlestickSeriesRef.current) return;

        if (mlSetup && mlSetup.symbol === symbol) {
            // Draw ML SL Line
            if (mlSetup.sl_price && mlSetup.sl_price > 0) {
                if (!mlSlLineRef.current) {
                    mlSlLineRef.current = candlestickSeriesRef.current.createPriceLine({
                        price: mlSetup.sl_price,
                        color: '#ef4444', // Red for SL
                        lineWidth: 1,
                        lineStyle: LineStyle.Solid, // Plain Solid
                        axisLabelVisible: true,
                        title: `🤖 AI SL (${mlSetup.confidence * 100}%)`,
                    });
                } else {
                    mlSlLineRef.current.applyOptions({ 
                        price: mlSetup.sl_price,
                        color: '#ef4444',
                        lineWidth: 1,
                        lineStyle: LineStyle.Solid,
                        title: `🤖 AI SL (${mlSetup.confidence * 100}%)`
                    });
                }
            } else if (mlSlLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(mlSlLineRef.current); } catch {}
                mlSlLineRef.current = null;
            }

            // Draw ML TP Line
            if (mlSetup.tp_price && mlSetup.tp_price > 0) {
                if (!mlTpLineRef.current) {
                    mlTpLineRef.current = candlestickSeriesRef.current.createPriceLine({
                        price: mlSetup.tp_price,
                        color: '#22c55e', // Green for TP
                        lineWidth: 1,
                        lineStyle: LineStyle.Solid, // Plain Solid
                        axisLabelVisible: true,
                        title: `🤖 AI TP (RR: ${mlSetup.rr_ratio})`,
                    });
                } else {
                    mlTpLineRef.current.applyOptions({ 
                        price: mlSetup.tp_price,
                        color: '#22c55e',
                        lineWidth: 1,
                        lineStyle: LineStyle.Solid,
                        title: `🤖 AI TP (RR: ${mlSetup.rr_ratio})`
                    });
                }
            } else if (mlTpLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(mlTpLineRef.current); } catch {}
                mlTpLineRef.current = null;
            }
        } else {
            // Remove lines if mlSetup is null
            if (mlSlLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(mlSlLineRef.current); } catch {}
                mlSlLineRef.current = null;
            }
            if (mlTpLineRef.current && candlestickSeriesRef.current) {
                try { candlestickSeriesRef.current.removePriceLine(mlTpLineRef.current); } catch {}
                mlTpLineRef.current = null;
            }
        }
    }, [mlSetup, symbol]);
}
