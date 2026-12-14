import React, { useEffect } from 'react';
import { toast } from 'react-hot-toast';
import type { CandlestickData, ISeriesApi } from 'lightweight-charts';
import type { IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { calculateUTBotPro, type UTBotProResult } from '@/utils/utBotPro';
import type { UTBotDataPoint } from '@/utils/indicators';
import { playUTBotSignalSound } from '@/components/features/market/UTBotHUD';
import { calculateGodModeSignal } from '@/utils/godModeSignal';
import type { QuantumAiResult } from '@/utils/quantumAi';
import { formatDisplayPrice, startStaggeredInterval } from '../orderFlowHelpers';

export interface UseChartMarkersParams {
    symbol: string;
    interval: string;
    indicatorSettings: IndicatorSettings;
    isThermalGuard: boolean;
    thermalIntervalScale: number;
    staggerDelayMs: number;
    candlesReadyTick: number;
    quantumAiData: QuantumAiResult[];
    godModeData: any;
    aetherFlowData: any;
    patternData: any[];
    setPatternData: React.Dispatch<React.SetStateAction<any[]>>;
    setUtBotHudData: React.Dispatch<React.SetStateAction<Pick<UTBotProResult, 'marketBias' | 'backtest' | 'activeSetup' | 'latestAdx' | 'latestRsi'> | null>>;
    candlestickSeriesRef: React.MutableRefObject<ISeriesApi<'Candlestick'> | null>;
    markersPluginRef: React.MutableRefObject<any>;
    allCandlesRef: React.MutableRefObject<any[]>;
    candlesVersionRef: React.MutableRefObject<number>;
    lastCandleRef: React.MutableRefObject<CandlestickData | null>;
    botTradeMarkersRef: React.MutableRefObject<any[]>;
    utBotMarkersRef: React.MutableRefObject<any[]>;
    quantumAiMarkersRef: React.MutableRefObject<any[]>;
    patternMarkersRef: React.MutableRefObject<any[]>;
    aetherMarkersRef: React.MutableRefObject<any[]>;
    mlPredictionMarkersRef: React.MutableRefObject<any[]>;
    godModeMarkersRef: React.MutableRefObject<any[]>;
    emaMarkersRef: React.MutableRefObject<any[]>;
    utBotPrimitiveRef: React.MutableRefObject<any>;
    wallsRef: React.MutableRefObject<any[]>;
    footprintDataRef: React.MutableRefObject<any[]>;
    safeSetMarkersRef: React.MutableRefObject<() => void>;
    syncUTBotOverlayRef: React.MutableRefObject<(candles: any[], settings: IndicatorSettings, liveLastOnly?: boolean, isInitialLoad?: boolean) => void>;
    prevUTBotStateRef: React.MutableRefObject<boolean>;
    lastAlertedUtBotSigRef: React.MutableRefObject<string>;
    lastUtBotHudSigRef: React.MutableRefObject<string>;
    lastUtBotCandleCountRef: React.MutableRefObject<number>;
}

export function useChartMarkers({
    symbol,
    interval,
    indicatorSettings,
    isThermalGuard,
    thermalIntervalScale,
    staggerDelayMs,
    candlesReadyTick,
    quantumAiData,
    godModeData,
    aetherFlowData,
    patternData,
    setPatternData,
    setUtBotHudData,
    candlestickSeriesRef,
    markersPluginRef,
    allCandlesRef,
    candlesVersionRef,
    lastCandleRef,
    botTradeMarkersRef,
    utBotMarkersRef,
    quantumAiMarkersRef,
    patternMarkersRef,
    aetherMarkersRef,
    mlPredictionMarkersRef,
    godModeMarkersRef,
    emaMarkersRef,
    utBotPrimitiveRef,
    wallsRef,
    footprintDataRef,
    safeSetMarkersRef,
    syncUTBotOverlayRef,
    prevUTBotStateRef,
    lastAlertedUtBotSigRef,
    lastUtBotHudSigRef,
    lastUtBotCandleCountRef,
}: UseChartMarkersParams) {
    // ── Safe Marker Setter Utility ──
    const safeSetMarkers = () => {
        if (!markersPluginRef.current) return;
        const allMarkers = [
            ...botTradeMarkersRef.current,
            ...utBotMarkersRef.current,
            ...quantumAiMarkersRef.current,
            ...patternMarkersRef.current,
            ...aetherMarkersRef.current,
            ...mlPredictionMarkersRef.current,
            ...godModeMarkersRef.current,
            ...emaMarkersRef.current,
        ];

        const grouped = allMarkers.reduce((acc, curr) => {
            if (!acc[curr.time]) acc[curr.time] = [];
            acc[curr.time].push(curr);
            return acc;
        }, {} as Record<string, any[]>);

        const deduplicatedMarkers = Object.keys(grouped).map(timeStr => {
            const items = grouped[timeStr];
            const bullItems = items.filter(i => i.position === 'belowBar');
            const bearItems = items.filter(i => i.position === 'aboveBar');
            const inItems = items.filter(i => i.position === 'inBar');

            const final = [];
            if (bullItems.length > 0) final.push({ ...bullItems[0], text: Array.from(new Set(bullItems.map(i => i.text))).filter(t => t).join(', ') });
            if (bearItems.length > 0) final.push({ ...bearItems[0], text: Array.from(new Set(bearItems.map(i => i.text))).filter(t => t).join(', ') });
            if (inItems.length > 0) final.push({ ...inItems[0], text: Array.from(new Set(inItems.map(i => i.text))).filter(t => t).join(', ') });
            return final;
        }).flat().sort((a, b) => a.time - b.time);

        try {
            markersPluginRef.current.setMarkers(deduplicatedMarkers);
        } catch (err) {
            console.error('Failed to set markers:', err);
        }
    };

    // Unified UT Bot Pro overlay updater used by initial history load, setting toggles, and live ticks
    syncUTBotOverlayRef.current = (
        candles: any[],
        settings: IndicatorSettings,
        liveLastOnly: boolean = false,
        isInitialLoad: boolean = false
    ) => {
        if (!candlestickSeriesRef.current || !utBotPrimitiveRef.current) return;

        if (!settings.showUTBot) {
            utBotPrimitiveRef.current.setPayload({
                fastPoints: [],
                slowPoints: [],
                activeSetup: null,
                showSLTP: false,
                tp1RR: settings.utBotTp1RR || 1.5,
                tp2RR: settings.utBotTp2RR || 2.5,
                visible: false,
            });
            if (lastUtBotHudSigRef.current !== '') {
                lastUtBotHudSigRef.current = '';
                setUtBotHudData(null);
            }
            lastAlertedUtBotSigRef.current = '';

            if (prevUTBotStateRef.current) {
                prevUTBotStateRef.current = false;
                if (candles.length > 0) {
                    const cleanedCandles = candles.map(c => ({ ...c, color: undefined, wickColor: undefined }));
                    candlestickSeriesRef.current.setData(cleanedCandles);
                    allCandlesRef.current = cleanedCandles;
                }
                if (lastCandleRef.current) {
                    const { color: _c, wickColor: _wc, ...rest } = lastCandleRef.current as any;
                    lastCandleRef.current = rest;
                }
                if (utBotMarkersRef.current.length > 0) {
                    utBotMarkersRef.current = [];
                    safeSetMarkers();
                }
            }
            return;
        }

        prevUTBotStateRef.current = true;
        const pro = calculateUTBotPro({
            candles,
            sensitivity: settings.utBotSensitivity,
            atrPeriod: settings.utBotAtrPeriod,
            useHeikinAshi: settings.utBotUseHeikinAshi,
            trendFilter: settings.utBotTrendFilter,
            emaPeriod: settings.utBotEmaPeriod,
            chopFilter: settings.utBotChopFilter,
            adxThreshold: settings.utBotAdxThreshold,
            candleClose: settings.utBotCandleClose,
            cooldownBars: settings.utBotCooldownBars,
            orderFlowConfirm: settings.utBotOrderFlowConfirm,
            hideWeakSignals: settings.utBotHideWeakSignals,
            tp1RR: settings.utBotTp1RR,
            tp2RR: settings.utBotTp2RR,
            retestSniper: settings.utBotRetestSniper,
            dualMode: settings.utBotDualMode,
            slowSensitivity: settings.utBotSlowSensitivity,
            slowAtrPeriod: settings.utBotSlowAtrPeriod,
            climaxGuard: settings.utBotClimaxGuard !== false,
            maxExtensionAtr: settings.utBotMaxExtensionAtr || 1.6,
            pullbackEntry: settings.utBotPullbackEntry !== false,
            fakeoutReversal: settings.utBotFakeoutReversal !== false,
            walls: wallsRef.current,
            footprintData: footprintDataRef.current,
        });

        utBotPrimitiveRef.current.setPayload({
            fastPoints: pro.fastPoints,
            slowPoints: pro.slowPoints,
            activeSetup: pro.activeSetup,
            showSLTP: Boolean(settings.utBotShowSLTP),
            tp1RR: settings.utBotTp1RR || 1.5,
            tp2RR: settings.utBotTp2RR || 2.5,
            visible: true,
        });

        // Update HUD state only when meaningful metrics change to prevent 200ms tick re-render churn
        const hudSig = `${pro.marketBias}|${pro.backtest.wins}/${pro.backtest.losses}/${pro.backtest.netR}|${pro.latestAdx}|${pro.latestRsi}|${pro.activeSetup?.time}:${pro.activeSetup?.kind}:${pro.activeSetup?.grade}:${pro.activeSetup?.sl}:${pro.activeSetup?.isInvalidated}`;
        if (settings.utBotShowHud !== false) {
            if (hudSig !== lastUtBotHudSigRef.current) {
                lastUtBotHudSigRef.current = hudSig;
                setUtBotHudData({
                    marketBias: pro.marketBias,
                    backtest: pro.backtest,
                    activeSetup: pro.activeSetup,
                    latestAdx: pro.latestAdx,
                    latestRsi: pro.latestRsi,
                });
            }
        } else if (lastUtBotHudSigRef.current !== '') {
            lastUtBotHudSigRef.current = '';
            setUtBotHudData(null);
        }

        const nextMarkers = pro.signals.map(s => {
            if (!s.isConfirmed) {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: '#f59e0b',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy' ? 'PRE BUY' : 'PRE SELL',
                };
            }
            if (s.kind === 'SWEEP_BUY' || s.kind === 'SWEEP_SELL') {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: s.side === 'buy' ? '#a855f7' : '#ec4899',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy'
                        ? (settings.utBotOrderFlowConfirm ? `SWEEP L ${s.grade}` : 'SWEEP L')
                        : (settings.utBotOrderFlowConfirm ? `SWEEP S ${s.grade}` : 'SWEEP S'),
                };
            }
            if (s.kind === 'DIP_BUY' || s.kind === 'DIP_SELL') {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: s.side === 'buy' ? '#06b6d4' : '#f43f5e',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy'
                        ? (settings.utBotOrderFlowConfirm ? `DIP BUY ${s.grade}` : 'DIP BUY')
                        : (settings.utBotOrderFlowConfirm ? `DIP SELL ${s.grade}` : 'DIP SELL'),
                };
            }
            if (s.isSnipe) {
                return {
                    time: s.time,
                    position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                    color: s.side === 'buy' ? '#10b981' : '#f97316',
                    shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                    text: s.side === 'buy'
                        ? (settings.utBotOrderFlowConfirm ? `SNIPE L ${s.grade}` : 'SNIPE L')
                        : (settings.utBotOrderFlowConfirm ? `SNIPE S ${s.grade}` : 'SNIPE S'),
                };
            }
            return {
                time: s.time,
                position: s.side === 'buy' ? 'belowBar' : 'aboveBar',
                color: s.side === 'buy' ? '#22c55e' : '#ef4444',
                shape: s.side === 'buy' ? 'arrowUp' : 'arrowDown',
                text: s.side === 'buy'
                    ? (settings.utBotOrderFlowConfirm ? `BUY ${s.grade}` : 'BUY')
                    : (settings.utBotOrderFlowConfirm ? `SELL ${s.grade}` : 'SELL'),
            };
        });

        const prevMarkers = utBotMarkersRef.current;
        const markersChanged =
            prevMarkers.length !== nextMarkers.length ||
            nextMarkers.some((m, idx) => prevMarkers[idx]?.time !== m.time || prevMarkers[idx]?.text !== m.text);
        if (markersChanged) {
            utBotMarkersRef.current = nextMarkers;
            safeSetMarkers();
        }

        // Fire real-time sound + toast alert once per newly confirmed live signal
        if (settings.utBotEnableAlerts && candles.length > 0 && pro.signals.length > 0) {
            const latestConfirmed = [...pro.signals].reverse().find(s => s.isConfirmed);
            const liveThresholdIdx = settings.utBotCandleClose ? candles.length - 2 : candles.length - 1;
            if (latestConfirmed && latestConfirmed.barIndex >= liveThresholdIdx) {
                const alertKey = `${latestConfirmed.time}:${latestConfirmed.kind}`;
                if (isInitialLoad) {
                    // Seed without firing historical sound on initial page load
                    lastAlertedUtBotSigRef.current = alertKey;
                } else if (lastAlertedUtBotSigRef.current !== alertKey) {
                    lastAlertedUtBotSigRef.current = alertKey;
                    playUTBotSignalSound(latestConfirmed.side, latestConfirmed.grade);
                    const label = latestConfirmed.kind.replace('_', ' ');
                    const msg = `${symbol.toUpperCase()} (${interval}) · UT Bot ${label} [${latestConfirmed.grade}] @ ${formatDisplayPrice(latestConfirmed.price)}`;
                    if (latestConfirmed.side === 'buy') {
                        toast.success(msg, { duration: 4000 });
                    } else {
                        toast.error(msg, { duration: 4000 });
                    }
                }
            }
        }

        const utData = pro.fastPoints;
        if (candles.length === 0) return;

        // Only call full setData when a new bar closed AND its final trend color actually changed (prevents 1,000-bar flash on every close!)
        const barCountChanged = candles.length !== lastUtBotCandleCountRef.current;
        lastUtBotCandleCountRef.current = candles.length;

        const prevClosedColorUnchanged = (() => {
            if (!liveLastOnly || !barCountChanged || candles.length < 2 || utData.length < 2) return false;
            const prevBar = candles[candles.length - 2];
            const prevUt = utData[utData.length - 2];
            if (!prevBar || !prevUt || prevBar.time !== prevUt.time) return false;
            const expectedColor = prevUt.color === 'green' ? '#22c55e' : prevUt.color === 'red' ? '#ef4444' : '#3b82f6';
            return prevBar.color === expectedColor;
        })();

        if (liveLastOnly && (!barCountChanged || prevClosedColorUnchanged)) {
            if (utData.length === 0) return;
            const lastUT = utData[utData.length - 1];
            const lastIdx = candles.length - 1;
            const baseCandle = candles[lastIdx];
            if (baseCandle && baseCandle.time === lastUT.time) {
                const candleColor = lastUT.color === 'green' ? '#22c55e' : lastUT.color === 'red' ? '#ef4444' : '#3b82f6';
                const coloredBar = { ...baseCandle, color: candleColor, wickColor: candleColor };
                allCandlesRef.current[lastIdx] = coloredBar;
                if (lastCandleRef.current && lastCandleRef.current.time === coloredBar.time) {
                    lastCandleRef.current = { ...lastCandleRef.current, color: candleColor, wickColor: candleColor };
                }
                candlestickSeriesRef.current.update(coloredBar);
            }
            return;
        }

        const utMap = new Map<any, UTBotDataPoint>();
        for (let i = 0; i < utData.length; i++) utMap.set(utData[i].time, utData[i]);

        const newCandles = candles.map(c => {
            const utPoint = utMap.get(c.time);
            if (utPoint) {
                const color = utPoint.color === 'green' ? '#22c55e' : utPoint.color === 'red' ? '#ef4444' : '#3b82f6';
                return { ...c, color, wickColor: color };
            }
            return { ...c, color: undefined, wickColor: undefined };
        });
        candlestickSeriesRef.current.setData(newCandles);
        allCandlesRef.current = newCandles;
        if (newCandles.length > 0) {
            const lastColored = newCandles[newCandles.length - 1];
            lastCandleRef.current = lastCandleRef.current && lastCandleRef.current.time === lastColored.time
                ? { ...lastCandleRef.current, color: lastColored.color, wickColor: lastColored.wickColor }
                : { ...lastColored };
        }
    };

        safeSetMarkersRef.current = safeSetMarkers;

    // ── Quantum AI Marker Rendering Effect ──
    useEffect(() => {
        if (!markersPluginRef.current) return;
        if (!indicatorSettings.showQuantumAI || quantumAiData.length === 0) {
            quantumAiMarkersRef.current = [];
        } else {
            quantumAiMarkersRef.current = quantumAiData
                .filter(d => d.bullEntry || d.bearEntry)
                .map(d => ({
                    time: d.time,
                    position: d.bullEntry ? 'belowBar' : 'aboveBar',
                    color: d.bullEntry ? '#a855f7' : '#ec4899', // purple for bull, pink for bear
                    shape: d.bullEntry ? 'arrowUp' : 'arrowDown',
                    text: d.bullEntry
                        ? `⚡ ${Math.round(d.bullConfidence)}%`
                        : `⚡ ${Math.round(d.bearConfidence)}%`,
                }));
        }
        safeSetMarkers();
    }, [quantumAiData, indicatorSettings.showQuantumAI]);

    // ── God Mode Signal Marker Rendering Effect ──
    useEffect(() => {
        if (!markersPluginRef.current || !lastCandleRef.current) return;
        if (!indicatorSettings.showLiquidationHeatmap || !indicatorSettings.liquidationShowSignalArrow || !godModeData) {
            godModeMarkersRef.current = [];
        } else {
            const result = calculateGodModeSignal(godModeData as any);
            if (result.signal !== 'NEUTRAL') {
                const isBuy = result.signal === 'BUY';
                godModeMarkersRef.current = [{
                    time: lastCandleRef.current.time,
                    position: isBuy ? 'belowBar' : 'aboveBar',
                    color: isBuy ? '#10b981' : '#ef4444',
                    shape: isBuy ? 'arrowUp' : 'arrowDown',
                    text: `GM ${result.signal} (${result.score})`
                }];
            } else {
                godModeMarkersRef.current = [];
            }
        }
        safeSetMarkers();
    }, [godModeData, indicatorSettings.showLiquidationHeatmap, indicatorSettings.liquidationShowSignalArrow, candlesReadyTick]);

    // ── SMC Flow / Aether Flow Marker Rendering Effect ──
    useEffect(() => {
        if (!markersPluginRef.current) return;
        if (!indicatorSettings.showAetherFlow || !aetherFlowData) {
            aetherMarkersRef.current = [];
        } else {
            let markers: any[] = [];
            if (indicatorSettings.aetherUtBot && aetherFlowData.ut_bot?.length > 0) {
                aetherFlowData.ut_bot.forEach(d => {
                    const isBuy = indicatorSettings.aetherSupertrend ? d.filtered_buy : d.buy_signal;
                    const isSell = indicatorSettings.aetherSupertrend ? d.filtered_sell : d.sell_signal;
                    if (isBuy) markers.push({ time: d.time, position: 'belowBar', color: '#22c55e', shape: 'arrowUp', text: 'BUY' });
                    if (isSell) markers.push({ time: d.time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: 'SELL' });
                });
            }
            if (indicatorSettings.aetherSmc && aetherFlowData.smc) {
                aetherFlowData.smc.swing_highs?.forEach((d: any) => {
                    markers.push({ time: d.time, position: 'aboveBar', color: '#f59e0b', shape: 'circle', text: 'HH' });
                });
                aetherFlowData.smc.swing_lows?.forEach((d: any) => {
                    markers.push({ time: d.time, position: 'belowBar', color: '#3b82f6', shape: 'circle', text: 'LL' });
                });
            }
            if (indicatorSettings.aether3BarReversal && aetherFlowData.three_bar_reversal) {
                aetherFlowData.three_bar_reversal.forEach((d: any) => {
                    if (d.type === 'bullish') markers.push({ time: d.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: '3BR Bull' });
                    if (d.type === 'bearish') markers.push({ time: d.time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: '3BR Bear' });
                });
            }
            if (indicatorSettings.aetherSupertrend && aetherFlowData.supertrend && aetherFlowData.supertrend.length > 0) {
                let lastTrend = aetherFlowData.supertrend[0].trend;
                for (let i = 1; i < aetherFlowData.supertrend.length; i++) {
                    const d = aetherFlowData.supertrend[i];
                    if (d.trend !== lastTrend) {
                        if (d.trend === 'bullish') markers.push({ time: d.time, position: 'belowBar', color: '#10b981', shape: 'arrowUp', text: 'ST Buy' });
                        if (d.trend === 'bearish') markers.push({ time: d.time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: 'ST Sell' });
                        lastTrend = d.trend;
                    }
                }
            }
            aetherMarkersRef.current = markers;
        }
        safeSetMarkers();
    }, [aetherFlowData, indicatorSettings.showAetherFlow, indicatorSettings.aetherUtBot, indicatorSettings.aetherSupertrend, indicatorSettings.aetherSmc, indicatorSettings.aether3BarReversal]);

    // ── Candlestick Pattern Interval & Marker Data ──
    useEffect(() => {
        if (!indicatorSettings.showCandlestickPatterns) {
            setPatternData([]);
            return;
        }

        let lastVersion = -1;
        const runPatternExtraction = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (candles.length === 0) return;
            if (lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;
            const markers: any[] = [];
            candles.forEach(c => {
                if (c.patterns && c.patterns.length > 0) {
                    c.patterns.forEach((p: any) => {
                        const isBullish = p.direction === 'bullish';
                        markers.push({
                            time: c.time,
                            position: isBullish ? 'belowBar' : 'aboveBar',
                            color: isBullish ? '#22c55e' : '#ef4444',
                            shape: isBullish ? 'arrowUp' : 'arrowDown',
                            text: p.name
                        });
                    });
                }
            });
            setPatternData(markers);
        };

        return startStaggeredInterval(
            runPatternExtraction,
            Math.round((isThermalGuard ? 7500 : 5000) * thermalIntervalScale),
            staggerDelayMs
        );
    }, [indicatorSettings.showCandlestickPatterns, isThermalGuard, thermalIntervalScale, staggerDelayMs]);

    useEffect(() => {
        if (!markersPluginRef.current) return;
        if (!indicatorSettings.showCandlestickPatterns) {
            patternMarkersRef.current = [];
        } else {
            patternMarkersRef.current = patternData;
        }
        safeSetMarkers();
    }, [patternData, indicatorSettings.showCandlestickPatterns]);

    return {
        safeSetMarkers,
    };
}
