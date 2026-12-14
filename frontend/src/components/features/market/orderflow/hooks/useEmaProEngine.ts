import React, { useCallback, useEffect, useRef } from 'react';
import { LineSeries, LineType, type ISeriesApi } from 'lightweight-charts';
import { marketDepthService } from '@/services/marketDepthService';
import type { IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { applySlopeColors, buildAtrBands, buildRibbonCloud, calculateFlexibleMA, calculateMTFFlexibleMA, calculateWilderATR, computeSlopeState, detectRibbonCrossovers, findEmaWallConfluence, RIBBON_DEFAULT_COLORS, type EmaCloudData, type EmaCrossSignal, type EmaHudTelemetry, type EmaTelemetryLine } from '@/utils/emaPro';
import { calculateBollingerBands, calculateRSI, DEFAULT_EMA_TIMEFRAMES, intervalToSeconds, reconcileHtfCandlesWithLive, type BollingerBandsDataPoint } from '@/utils/indicators';
import { sanitizeAndSortCandles } from '@/utils/candleTime';
import { formatDisplayPrice } from '../orderFlowHelpers';
import type { IchimokuProResult } from '@/utils/ichimokuPro';

export interface UseEmaProEngineParams {
    symbol: string;
    exchange: string;
    interval: string;
    isDark: boolean;
    indicatorSettings: IndicatorSettings;
    candlesReadyTick: number;
    bbData: BollingerBandsDataPoint[];
    godModeData: any;
    chartRef: React.MutableRefObject<any>;
    emaSeriesRef: React.MutableRefObject<ISeriesApi<'Line'> | null>;
    emaSeriesMapRef: React.MutableRefObject<Map<string, ISeriesApi<'Line'>>>;
    bbUpperSeriesRef: React.MutableRefObject<ISeriesApi<'Line'> | null>;
    bbLowerSeriesRef: React.MutableRefObject<ISeriesApi<'Line'> | null>;
    bbMiddleSeriesRef: React.MutableRefObject<ISeriesApi<'Line'> | null>;
    rsiSeriesRef: React.MutableRefObject<ISeriesApi<'Line'> | null>;
    volumeSeriesRef: React.MutableRefObject<ISeriesApi<'Histogram'> | null>;
    htfCandlesCacheRef: React.MutableRefObject<Record<string, { candles: any[]; lastFetch: number }>>;
    htfEmaInFlightRef: React.MutableRefObject<Set<string>>;
    allCandlesRef: React.MutableRefObject<any[]>;
    activeSymbolRef: React.MutableRefObject<string>;
    activeExchangeRef: React.MutableRefObject<string>;
    activeIntervalRef: React.MutableRefObject<string>;
    indicatorSettingsRef: React.MutableRefObject<IndicatorSettings>;
    autoFiboLiveRef: React.MutableRefObject<{ walls: any[]; godModeData: any; currentPrice: number }>;
    lastEmaHudSigRef: React.MutableRefObject<string>;
    emaMarkersRef: React.MutableRefObject<any[]>;
    safeSetMarkersRef: React.MutableRefObject<() => void>;
    syncUTBotOverlayRef: React.MutableRefObject<(candles: any[], settings: IndicatorSettings, liveLastOnly?: boolean, isInitialLoad?: boolean) => void>;
    utBotPrimitiveRef: React.MutableRefObject<any>;
    measureAxisOffsetsRef: React.MutableRefObject<() => void>;
    setMtfEmaValues: React.Dispatch<React.SetStateAction<Record<string, number>>>;
    setEmaCloudData: React.Dispatch<React.SetStateAction<EmaCloudData | null>>;
    setBbData: React.Dispatch<React.SetStateAction<BollingerBandsDataPoint[]>>;
    setIchimokuData: React.Dispatch<React.SetStateAction<IchimokuProResult | null>>;
}

export function useEmaProEngine({
    symbol,
    exchange,
    interval,
    isDark,
    indicatorSettings,
    candlesReadyTick,
    bbData,
    godModeData,
    chartRef,
    emaSeriesRef,
    emaSeriesMapRef,
    bbUpperSeriesRef,
    bbLowerSeriesRef,
    bbMiddleSeriesRef,
    rsiSeriesRef,
    volumeSeriesRef,
    htfCandlesCacheRef,
    htfEmaInFlightRef,
    allCandlesRef,
    activeSymbolRef,
    activeExchangeRef,
    activeIntervalRef,
    indicatorSettingsRef,
    autoFiboLiveRef,
    lastEmaHudSigRef,
    emaMarkersRef,
    safeSetMarkersRef,
    syncUTBotOverlayRef,
    utBotPrimitiveRef,
    measureAxisOffsetsRef,
    setMtfEmaValues,
    setEmaCloudData,
    setBbData,
    setIchimokuData,
}: UseEmaProEngineParams) {
    // Shared MTF EMA Cache Refresher (used by both syncMtfEma and live runFastIndicators)
    const refreshMtfEmaCache = useCallback((tf: string, currentSymbol: string, currentExchange: string, currentInterval: string) => {
        const cacheKey = `${currentExchange}:${currentSymbol}:${tf}`;
        if (htfEmaInFlightRef.current.has(cacheKey)) return;
        htfEmaInFlightRef.current.add(cacheKey);
        const fetchLimit = intervalToSeconds(tf) < intervalToSeconds(currentInterval) ? 1000 : 500;
        marketDepthService.getOHLCV(currentSymbol, currentExchange, tf, fetchLimit)
            .then((fetched) => {
                if (
                    activeSymbolRef.current.toUpperCase() !== currentSymbol ||
                    activeExchangeRef.current !== currentExchange ||
                    activeIntervalRef.current !== currentInterval
                ) return;
                if (Array.isArray(fetched) && fetched.length > 0) {
                    const formatted = sanitizeAndSortCandles(fetched);
                    htfCandlesCacheRef.current[cacheKey] = { candles: formatted, lastFetch: Date.now() };
                    const liveSettings = indicatorSettingsRef.current;
                    if (liveSettings.showEMA && allCandlesRef.current.length > 0) {
                        syncEmaProRef.current(allCandlesRef.current, liveSettings, true);
                    }
                }
            })
            .catch(() => {})
            .finally(() => {
                htfEmaInFlightRef.current.delete(cacheKey);
            });
    }, []);
    const refreshMtfEmaCacheRef = useRef(refreshMtfEmaCache);
    refreshMtfEmaCacheRef.current = refreshMtfEmaCache;

    // Unified EMA Pro Engine (MTF Stack + 4x Ribbon + Cloud + Slope + ATR Stretch + Cross Signals + L2 Confluence)
    const syncEmaPro = useCallback((candles: any[], settings: IndicatorSettings, isLiveTick: boolean = false) => {
        if (!chartRef.current) return;
        const chart = chartRef.current;

        if (!settings.showEMA) {
            emaSeriesMapRef.current.forEach((series) => {
                try { series.applyOptions({ visible: false, lastValueVisible: false, title: '' }); } catch {}
            });
            if (emaSeriesRef.current) {
                try { emaSeriesRef.current.applyOptions({ visible: false, lastValueVisible: false, title: '' }); } catch {}
            }
            if (emaMarkersRef.current.length > 0) {
                emaMarkersRef.current = [];
                safeSetMarkersRef.current();
            }
            lastEmaHudSigRef.current = '';
            setEmaCloudData(null);
            setIchimokuData(null);
            setMtfEmaValues({});
            return;
        }

        if (!candles || candles.length === 0) return;

        if (emaSeriesRef.current) {
            try { emaSeriesRef.current.applyOptions({ visible: false, lastValueVisible: false, title: '' }); } catch {}
        }

        const emaMode = settings.emaMode || 'mtf';
        const maType = settings.emaType || 'EMA';
        const maSource = settings.emaSource || 'close';
        const renderMode = settings.emaRenderMode || 'smooth';
        const lineWidth = ([1, 2, 3].includes(Number(settings.emaLineWidth)) ? Number(settings.emaLineWidth) : 1) as 1 | 2 | 3;
        const emaLineType = (emaMode === 'mtf' && renderMode === 'stepped') ? LineType.WithSteps : LineType.Curved;
        const showPriceLabels = settings.emaShowPriceLabels !== false;
        const slopeColoring = Boolean(settings.emaSlopeColoring);
        const showCloud = settings.emaShowCloud !== false;
        const showAtrBand = Boolean(settings.emaShowAtrBand);
        const atrMult = settings.emaAtrMult ?? 2.0;
        const showSignals = settings.emaShowSignals !== false;
        const showConfluence = settings.emaShowConfluence !== false;

        const atrSeries = calculateWilderATR(candles, 14);
        const latestAtr = atrSeries[atrSeries.length - 1] || 0;
        const { walls: liveWalls, godModeData: liveGodMode, currentPrice: livePx } = autoFiboLiveRef.current;
        const curPx = livePx > 0 ? livePx : Number(candles[candles.length - 1]?.close || 0);
        const nowMs = Date.now();
        const curSym = symbol.toUpperCase();
        const curEx = exchange;
        const curInt = interval;

        const activeSpecs: { key: string; label: string; period: number; color: string; pts: { time: any; value: number }[] }[] = [];

        if (emaMode === 'ribbon') {
            const periods = Array.isArray(settings.emaRibbonPeriods) && settings.emaRibbonPeriods.length === 4
                ? settings.emaRibbonPeriods
                : [9, 21, 50, 200];
            periods.forEach((p, idx) => {
                const key = `ribbon_${idx}`;
                const color = (settings.emaCustomColors && settings.emaCustomColors[key]) || RIBBON_DEFAULT_COLORS[idx];
                const pts = calculateFlexibleMA(candles, p, maType, maSource);
                activeSpecs.push({ key, label: `${p}`, period: p, color, pts });
            });
        } else {
            const activeTfs = settings.emaTimeframes && settings.emaTimeframes.length > 0 ? settings.emaTimeframes : ['1m'];
            const period = Math.max(1, Math.floor(Number(settings.emaPeriod) || 7));
            activeTfs.forEach((tf) => {
                const tfStyle = DEFAULT_EMA_TIMEFRAMES[tf] || { timeframe: tf, label: tf, color: '#f59e0b', lineWidth: 1 };
                const color = (settings.emaCustomColors && settings.emaCustomColors[tf]) || tfStyle.color;
                let pts: { time: any; value: number }[] = [];
                if (tf === curInt) {
                    pts = calculateFlexibleMA(candles, period, maType, maSource);
                } else {
                    const cacheKey = `${curEx}:${curSym}:${tf}`;
                    const cached = htfCandlesCacheRef.current[cacheKey];
                    const hasFreshCache = Boolean(cached && nowMs - cached.lastFetch < 30000 && cached.candles.length >= period);
                    if (!hasFreshCache) {
                        refreshMtfEmaCacheRef.current(tf, curSym, curEx, curInt);
                    }
                    const cachedCandles = (cached && cached.candles.length >= period) ? cached.candles : null;
                    const reconciled = cachedCandles ? reconcileHtfCandlesWithLive(cachedCandles, candles, tf) : null;
                    pts = calculateMTFFlexibleMA(candles, curInt, tf, period, renderMode, reconciled, maType, maSource);
                }
                activeSpecs.push({ key: tf, label: tfStyle.label, period, color, pts });
            });
        }

        const activeKeySet = new Set(activeSpecs.map(s => s.key));
        emaSeriesMapRef.current.forEach((series, key) => {
            if (!activeKeySet.has(key)) {
                try { chart.removeSeries(series); } catch {}
                emaSeriesMapRef.current.delete(key);
            }
        });

        const newLatestValues: Record<string, number> = {};
        const telemetryLines: EmaTelemetryLine[] = [];

        activeSpecs.forEach((spec) => {
            let series = emaSeriesMapRef.current.get(spec.key);
            const title = showPriceLabels
                ? (emaMode === 'ribbon' ? `${maType} ${spec.period}` : `${maType} ${spec.period} (${spec.key})`)
                : '';

            if (!series) {
                series = chart.addSeries(LineSeries, {
                    color: spec.color,
                    lineWidth,
                    lineType: emaLineType,
                    priceScaleId: 'right',
                    title,
                    lastValueVisible: showPriceLabels,
                    priceLineVisible: false,
                    crosshairMarkerVisible: true,
                    visible: true,
                    priceFormat: {
                        type: 'custom',
                        minMove: 0.0000000001,
                        formatter: formatDisplayPrice,
                    },
                });
                emaSeriesMapRef.current.set(spec.key, series);
            } else {
                series.applyOptions({
                    color: spec.color,
                    lineWidth,
                    lineType: emaLineType,
                    title,
                    visible: true,
                    lastValueVisible: showPriceLabels,
                    priceLineVisible: false,
                });
            }

            if (spec.pts.length > 0) {
                const coloredPts = applySlopeColors(spec.pts, latestAtr, slopeColoring, spec.color);
                series.setData(coloredPts as any);
                const lastVal = spec.pts[spec.pts.length - 1].value;
                newLatestValues[spec.key] = lastVal;

                const pctDist = curPx > 0 ? ((curPx - lastVal) / lastVal) * 100 : 0;
                const atrDist = latestAtr > 0 ? (curPx - lastVal) / latestAtr : 0;
                const tolerance = Math.min(lastVal * 0.0025, latestAtr > 0 ? latestAtr * 0.5 : lastVal * 0.0025);
                const confluence = showConfluence
                    ? findEmaWallConfluence(lastVal, tolerance, liveWalls, liveGodMode?.magnet_zones || [])
                    : undefined;

                telemetryLines.push({
                    key: spec.key,
                    label: spec.label,
                    period: spec.period,
                    value: lastVal,
                    color: spec.color,
                    pctDist,
                    atrDist,
                    position: curPx >= lastVal ? 'ABOVE' : 'BELOW',
                    slope: computeSlopeState(spec.pts, latestAtr),
                    confluence,
                });
            } else {
                try {
                    series.setData([]);
                    series.applyOptions({ visible: false, lastValueVisible: false, title: '' });
                } catch {}
            }
        });

        // Order specs fastest-to-slowest regardless of pill click order or custom ribbon values
        const orderedSpecs = [...activeSpecs].sort((a, b) =>
            emaMode === 'ribbon'
                ? a.period - b.period
                : intervalToSeconds(a.key) - intervalToSeconds(b.key)
        );
        const fastSpec = orderedSpecs[0];
        const midSpec = orderedSpecs[1];
        const slowSpec = emaMode === 'ribbon' ? orderedSpecs[2] : orderedSpecs[orderedSpecs.length - 1];

        const fastPts = fastSpec?.pts || [];
        const midPts = midSpec?.pts || [];
        const slowPts = slowSpec?.pts || [];

        const cloudPoints = showCloud && orderedSpecs.length >= 2 && fastPts.length > 0 && slowPts.length > 0
            ? buildRibbonCloud(fastPts, slowPts)
            : [];
        const atrBands = showAtrBand && fastPts.length > 0
            ? buildAtrBands(candles, fastPts, atrSeries, atrMult)
            : [];
        const crossSignals: EmaCrossSignal[] = orderedSpecs.length >= 2 && fastPts.length > 0 && midPts.length > 0
            ? detectRibbonCrossovers(
                fastPts,
                midPts,
                emaMode === 'ribbon' ? fastSpec.period : fastSpec.label,
                emaMode === 'ribbon' ? midSpec.period : midSpec.label
              )
            : [];

        if (showSignals && crossSignals.length > 0) {
            const nextMarkers = crossSignals.map(sig => ({
                time: sig.time,
                position: sig.type === 'golden' ? 'belowBar' : 'aboveBar',
                color: sig.type === 'golden' ? '#10b981' : '#f43f5e',
                shape: sig.type === 'golden' ? 'arrowUp' : 'arrowDown',
                text: sig.label,
            }));
            emaMarkersRef.current = nextMarkers;
            safeSetMarkersRef.current();
        } else if (emaMarkersRef.current.length > 0) {
            emaMarkersRef.current = [];
            safeSetMarkersRef.current();
        }

        // Stack Alignment & Stretch Gauge
        const orderedTelemetry = [...telemetryLines].sort((a, b) =>
            emaMode === 'ribbon'
                ? a.period - b.period
                : intervalToSeconds(a.key) - intervalToSeconds(b.key)
        );
        const aboveCount = orderedTelemetry.filter(l => l.position === 'ABOVE').length;
        const belowCount = orderedTelemetry.length - aboveCount;
        const stackTotal = orderedTelemetry.length;
        const stackScore = Math.max(aboveCount, belowCount);
        const stackBias: EmaHudTelemetry['stackBias'] =
            stackTotal > 0 && aboveCount === stackTotal
                ? 'BULL STACK'
                : stackTotal > 0 && belowCount === stackTotal
                    ? 'BEAR STACK'
                    : 'CONFLICT';

        const primaryLine = orderedTelemetry[0];
        const stretchAtr = primaryLine ? primaryLine.atrDist : 0;
        const stretchPct = primaryLine ? primaryLine.pctDist : 0;
        const stretchState: EmaHudTelemetry['stretchState'] =
            stretchAtr >= 2.2
                ? 'EXTENDED BULL'
                : stretchAtr <= -2.2
                    ? 'EXTENDED BEAR'
                    : Math.abs(stretchAtr) <= 0.6
                        ? 'EQUILIBRIUM'
                        : 'PULLBACK';

        const lastCross = crossSignals.length > 0 ? crossSignals[crossSignals.length - 1] : null;
        const telemetry: EmaHudTelemetry | null = orderedTelemetry.length > 0
            ? {
                mode: emaMode,
                maType,
                source: maSource,
                stackScore,
                stackTotal,
                stackBias,
                stretchAtr,
                stretchPct,
                stretchState,
                currentPrice: curPx,
                atr: latestAtr,
                lines: orderedTelemetry,
                lastCross,
            }
            : null;

        const hudSig = [
            emaMode, maType, maSource, showCloud ? 1 : 0, showAtrBand ? atrMult : 0, isDark ? 1 : 0,
            Math.round(curPx * 10000),
            orderedTelemetry.map(l => `${l.key}:${l.value.toFixed(5)}:${l.slope}:${l.confluence?.badgeText || ''}`).join(','),
            lastCross ? `${lastCross.time}:${lastCross.type}` : '',
        ].join('|');

        if (!isLiveTick || hudSig !== lastEmaHudSigRef.current) {
            lastEmaHudSigRef.current = hudSig;
            setEmaCloudData({
                cloudPoints,
                atrBands,
                telemetry,
                showCloud,
                showAtrBand,
                isDark,
            });
        }

        if (Object.keys(newLatestValues).length > 0) {
            setMtfEmaValues(prev => {
                const next: Record<string, number> = {};
                let changed = false;
                activeSpecs.forEach(s => {
                    if (newLatestValues[s.key] !== undefined) {
                        next[s.key] = newLatestValues[s.key];
                    } else if (prev[s.key] !== undefined) {
                        next[s.key] = prev[s.key];
                    }
                    if (next[s.key] !== prev[s.key]) changed = true;
                });
                if (!changed && Object.keys(next).length === Object.keys(prev).length) return prev;
                return next;
            });
        }
    }, [interval, symbol, exchange, isDark]);

    const syncEmaProRef = useRef(syncEmaPro);
    syncEmaProRef.current = syncEmaPro;

    // ── Multi-Timeframe & Ribbon EMA Synchronizer ──
    const syncMtfEma = useCallback(async (customCandles?: any[]) => {
        const candles = customCandles || allCandlesRef.current;
        syncEmaPro(candles, indicatorSettings, false);
    }, [syncEmaPro, indicatorSettings]);

    // Update Indicators
    useEffect(() => {
        if (!emaSeriesRef.current || !bbUpperSeriesRef.current || !bbMiddleSeriesRef.current || !bbLowerSeriesRef.current || !rsiSeriesRef.current) return;

        const data = allCandlesRef.current;

        syncMtfEma(data);
        const showBB = indicatorSettings.showBB;
        bbUpperSeriesRef.current.applyOptions({ visible: showBB, priceLineVisible: false, lastValueVisible: false });
        bbMiddleSeriesRef.current.applyOptions({ visible: showBB, priceLineVisible: false, lastValueVisible: false });
        bbLowerSeriesRef.current.applyOptions({ visible: showBB, priceLineVisible: false, lastValueVisible: false });
        rsiSeriesRef.current.applyOptions({ visible: indicatorSettings.showRSI, priceLineVisible: false, lastValueVisible: false });
        if (utBotPrimitiveRef.current) utBotPrimitiveRef.current.setVisible(indicatorSettings.showUTBot);

        if (chartRef.current) {
            chartRef.current.priceScale('left').applyOptions({ visible: indicatorSettings.showRSI || indicatorSettings.showMACD });
            requestAnimationFrame(() => measureAxisOffsetsRef.current());
        }

        if (volumeSeriesRef.current) {
            volumeSeriesRef.current.applyOptions({ visible: indicatorSettings.showVolume });
        }

        if (data.length === 0) return;

        const bbP = Math.max(1, Math.floor(Number(indicatorSettings.bbPeriod) || 20));
        const bbDev = Number.isFinite(Number(indicatorSettings.bbStdDev)) && Number(indicatorSettings.bbStdDev) > 0 ? Number(indicatorSettings.bbStdDev) : 2;
        const rsiP = Math.max(1, Math.floor(Number(indicatorSettings.rsiPeriod) || 14));

        if (showBB && bbUpperSeriesRef.current && bbMiddleSeriesRef.current && bbLowerSeriesRef.current) {
            const bbResult = calculateBollingerBands(data, bbP, bbDev);
            bbUpperSeriesRef.current.setData(bbResult.map(d => ({ time: d.time, value: d.upper })) as any);
            bbMiddleSeriesRef.current.setData(bbResult.map(d => ({ time: d.time, value: d.middle })) as any);
            bbLowerSeriesRef.current.setData(bbResult.map(d => ({ time: d.time, value: d.lower })) as any);
            setBbData(bbResult);
        } else if (!showBB && bbData.length > 0) {
            setBbData([]);
        }
        if (indicatorSettings.showRSI && rsiSeriesRef.current) {
            rsiSeriesRef.current.setData(calculateRSI(data, rsiP) as any);
        }

        syncUTBotOverlayRef.current(data, indicatorSettings, false);

    }, [
        syncMtfEma,
        indicatorSettings.showBB,
        indicatorSettings.bbPeriod,
        indicatorSettings.bbStdDev,
        indicatorSettings.showRSI,
        indicatorSettings.rsiPeriod,
        indicatorSettings.showUTBot,
        indicatorSettings.utBotSensitivity,
        indicatorSettings.utBotAtrPeriod,
        indicatorSettings.utBotUseHeikinAshi,
        indicatorSettings.utBotTrendFilter,
        indicatorSettings.utBotEmaPeriod,
        indicatorSettings.utBotChopFilter,
        indicatorSettings.utBotAdxThreshold,
        indicatorSettings.utBotCandleClose,
        indicatorSettings.utBotCooldownBars,
        indicatorSettings.utBotOrderFlowConfirm,
        indicatorSettings.utBotHideWeakSignals,
        indicatorSettings.utBotShowSLTP,
        indicatorSettings.utBotTp1RR,
        indicatorSettings.utBotTp2RR,
        indicatorSettings.utBotRetestSniper,
        indicatorSettings.utBotDualMode,
        indicatorSettings.utBotSlowSensitivity,
        indicatorSettings.utBotSlowAtrPeriod,
        indicatorSettings.utBotClimaxGuard,
        indicatorSettings.utBotMaxExtensionAtr,
        indicatorSettings.utBotPullbackEntry,
        indicatorSettings.utBotFakeoutReversal,
        indicatorSettings.utBotShowHud,
        indicatorSettings.utBotEnableAlerts,
        indicatorSettings.showVolume,
        indicatorSettings.showMACD,
        indicatorSettings.showEMA,
        indicatorSettings.emaPeriod,
        indicatorSettings.emaTimeframes,
        indicatorSettings.emaRenderMode,
        indicatorSettings.emaShowPriceLabels,
        indicatorSettings.emaCustomColors,
        indicatorSettings.emaMode,
        indicatorSettings.emaType,
        indicatorSettings.emaSource,
        indicatorSettings.emaRibbonPeriods,
        indicatorSettings.emaShowCloud,
        indicatorSettings.emaSlopeColoring,
        indicatorSettings.emaShowAtrBand,
        indicatorSettings.emaAtrMult,
        indicatorSettings.emaLineWidth,
        indicatorSettings.emaShowHud,
        indicatorSettings.emaShowConfluence,
        indicatorSettings.emaShowSignals,
        candlesReadyTick
    ]);

    return {
        refreshMtfEmaCache,
        refreshMtfEmaCacheRef,
        syncEmaPro,
        syncEmaProRef,
        syncMtfEma,
    };
}
