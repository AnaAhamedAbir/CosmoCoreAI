import React, { useEffect, useRef } from 'react';
import { toast } from 'react-hot-toast';
import { marketDepthService } from '@/services/marketDepthService';
import type { IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import type { FibonacciData } from '@/components/features/market/FibonacciCloudRenderer';
import { calculateAutoFibo, detectFiboLevelCross, playAutoFiboAlertSound } from '@/utils/autoFibo';
import { detectEmaPriceCrossAlert, playEmaProAlertSound, type EmaCloudData } from '@/utils/emaPro';
import { detectSmcProAlert, playSmcProAlertSound, type SmcProOverlayData } from '@/utils/smcPro';
import type { SMCResult } from '@/utils/smartMoneyConcepts';
import { calculateAdaptiveTrendFinder, type TrendFinderResult } from '@/utils/indicators';
import { calculateIchimokuPro, playIchimokuAlertSound, type IchimokuProResult } from '@/utils/ichimokuPro';
import { evaluateMtfTrendConfluence, getDefaultMtfTimeframe, playTrendSignalSound, type TrendMtfConfluence } from '@/utils/adaptiveTrendPro';
import { calculateTradingZonePro, evaluateMtfTradingZoneFromResult, type TradingZoneMtfConfluence, type TradingZoneResult } from '@/utils/tradingZonePro';
import { applyTradingZoneOrderFlowFusion } from '@/utils/tradingZoneOrderFlowFusion';
import type { LiveOrderFlowForceSnapshot } from '@/utils/liveOrderFlowForce';
import type { StopLossClusterMap } from '@/utils/stopLossClusterModel';
import type { FootprintBreakoutVerdict } from '@/utils/footprintBreakoutEngine';
import { computeSpikeHazard, type SpikeNewsContextData } from '@/utils/spikeHazardEngine';
import { intervalToSec, sanitizeAndSortCandles } from '@/utils/candleTime';
import { formatDisplayPrice, startStaggeredInterval } from '../orderFlowHelpers';

export interface UseChartProOverlayIndicatorsParams {
    symbol: string;
    exchange: string;
    interval: string;
    currentPrice: number;
    isDark: boolean;
    isProUser: boolean;
    indicatorSettings: IndicatorSettings;
    isThermalGuard: boolean;
    thermalIntervalScale: number;
    staggerDelayMs: number;
    candlesReadyTick: number;
    emaCloudData: EmaCloudData | null;
    fiboData: FibonacciData | null;
    smcData: SMCResult | null;
    smcProData: SmcProOverlayData | null;
    allCandlesRef: React.MutableRefObject<any[]>;
    candlesVersionRef: React.MutableRefObject<number>;
    activeSymbolRef: React.MutableRefObject<string>;
    activeExchangeRef: React.MutableRefObject<string>;
    activeIntervalRef: React.MutableRefObject<string>;
    htfCandlesCacheRef: React.MutableRefObject<Record<string, { candles: any[]; lastFetch: number }>>;
    lastFiboSigRef: React.MutableRefObject<string>;
    autoFiboLiveRef: React.MutableRefObject<{ walls: any[]; godModeData: any; currentPrice: number }>;
    fiboAlertCooldownRef: React.MutableRefObject<Map<number, number>>;
    prevFiboAlertPriceRef: React.MutableRefObject<number>;
    emaAlertCooldownRef: React.MutableRefObject<Map<string, number>>;
    prevEmaAlertPriceRef: React.MutableRefObject<number>;
    lastAlertedEmaCrossRef: React.MutableRefObject<string>;
    smcAlertCooldownRef: React.MutableRefObject<Map<string, number>>;
    prevSmcAlertPriceRef: React.MutableRefObject<number>;
    lastAlertedSmcStructRef: React.MutableRefObject<string>;
    trendFinderInitedRef: React.MutableRefObject<boolean>;
    lastAlertedTrendSigRef: React.MutableRefObject<string>;
    tradingZoneInitedRef: React.MutableRefObject<boolean>;
    lastAlertedTradingZoneRef: React.MutableRefObject<string>;
    tradingZoneHtfInFlightRef: React.MutableRefObject<Set<string>>;
    tradingZoneContextKeyRef: React.MutableRefObject<string>;
    latestTradingZoneResultRef: React.MutableRefObject<TradingZoneResult | null>;
    liveOrderbookRef: React.MutableRefObject<{ bids: any[]; asks: any[] }>;
    cvdDataRef: React.MutableRefObject<any[]>;
    cvdMetaRef: React.MutableRefObject<any>;
    liveForceRef?: React.MutableRefObject<LiveOrderFlowForceSnapshot | null>;
    slClustersRef?: React.MutableRefObject<StopLossClusterMap | null>;
    footprintVerdictRef?: React.MutableRefObject<FootprintBreakoutVerdict | null>;
    spikeNewsRef?: React.MutableRefObject<SpikeNewsContextData | null>;
    setFiboData: React.Dispatch<React.SetStateAction<FibonacciData | null>>;
    setIchimokuData: React.Dispatch<React.SetStateAction<IchimokuProResult | null>>;
    setTrendFinderData: React.Dispatch<React.SetStateAction<TrendFinderResult | null>>;
    setTrendFinderMtfData: React.Dispatch<React.SetStateAction<TrendMtfConfluence | null>>;
    setTradingZoneData: (result: TradingZoneResult | null, ctxKey?: string) => void;
    setTradingZoneMtfData: (mtf: TradingZoneMtfConfluence | null, ctxKey?: string) => void;
}

export function useChartProOverlayIndicators({
    symbol,
    exchange,
    interval,
    currentPrice,
    isDark,
    isProUser,
    indicatorSettings,
    isThermalGuard,
    thermalIntervalScale,
    staggerDelayMs,
    candlesReadyTick,
    emaCloudData,
    fiboData,
    smcData,
    smcProData,
    allCandlesRef,
    candlesVersionRef,
    activeSymbolRef,
    activeExchangeRef,
    activeIntervalRef,
    htfCandlesCacheRef,
    lastFiboSigRef,
    autoFiboLiveRef,
    fiboAlertCooldownRef,
    prevFiboAlertPriceRef,
    emaAlertCooldownRef,
    prevEmaAlertPriceRef,
    lastAlertedEmaCrossRef,
    smcAlertCooldownRef,
    prevSmcAlertPriceRef,
    lastAlertedSmcStructRef,
    trendFinderInitedRef,
    lastAlertedTrendSigRef,
    tradingZoneInitedRef,
    lastAlertedTradingZoneRef,
    tradingZoneHtfInFlightRef,
    tradingZoneContextKeyRef,
    latestTradingZoneResultRef,
    liveOrderbookRef,
    cvdDataRef,
    cvdMetaRef,
    liveForceRef,
    slClustersRef,
    footprintVerdictRef,
    spikeNewsRef,
    setFiboData,
    setIchimokuData,
    setTrendFinderData,
    setTrendFinderMtfData,
    setTradingZoneData,
    setTradingZoneMtfData,
}: UseChartProOverlayIndicatorsParams) {
    const htfFiboInFlightRef = useRef<Set<string>>(new Set());
    const ichimokuInitedRef = useRef<boolean>(false);
    const lastAlertedIchimokuSigRef = useRef<string>('');
    const tradingZoneParamKeyRef = useRef<string>('');
    const lastTradingZoneSigRef = useRef<string>('');
    const lastTradingZoneMtfSigRef = useRef<string>('');
    const cachedHtfZoneRef = useRef<{
        cacheKey: string;
        lastBarTime: number;
        lastBarHigh: number;
        lastBarLow: number;
        lastBarClose: number;
        configSig: string;
        htfResult: TradingZoneResult | null;
    } | null>(null);
    const tzShowFakeoutsRef = useRef<boolean>(indicatorSettings.tradingZoneShowFakeouts !== false);
    tzShowFakeoutsRef.current = indicatorSettings.tradingZoneShowFakeouts !== false;
    const tzEnableAlertsRef = useRef<boolean>(indicatorSettings.tradingZoneEnableAlerts !== false);
    tzEnableAlertsRef.current = indicatorSettings.tradingZoneEnableAlerts !== false;

    useEffect(() => {
        if (!indicatorSettings.showAutoFibo) {
            lastFiboSigRef.current = '';
            setFiboData(null);
            return;
        }

        let isCancelled = false;
        let lastVersion = -1;
        let lastConfluenceBucket = -1;

        const targetTf = indicatorSettings.autoFiboTimeframe && indicatorSettings.autoFiboTimeframe !== 'chart'
            ? indicatorSettings.autoFiboTimeframe
            : interval;
        const isMtf = targetTf !== interval;
        const safeLookback = Math.min(1000, Math.max(10, Math.floor(Number(indicatorSettings.autoFiboLookback) || 50)));

        const runFiboWithSource = (sourceCandles: any[]) => {
            if (isCancelled) return;
            const { walls: liveWalls, godModeData: liveGodMode, currentPrice: livePx } = autoFiboLiveRef.current;
            const effectivePx = livePx > 0
                ? livePx
                : Number(allCandlesRef.current[allCandlesRef.current.length - 1]?.close ?? 0);

            const result = calculateAutoFibo(sourceCandles, {
                lookback: safeLookback,
                anchorMode: indicatorSettings.autoFiboAnchorMode || 'pivot',
                pivotDepth: indicatorSettings.autoFiboPivotDepth ?? 5,
                preset: indicatorSettings.autoFiboPreset || 'all',
                showRetracements: indicatorSettings.autoFiboShowRetracements !== false,
                showExtensions: indicatorSettings.autoFiboShowExtensions !== false,
                showCloud: indicatorSettings.autoFiboShowCloud !== false,
                cloudOpacity: indicatorSettings.autoFiboCloudOpacity ?? 0.15,
                showGoldenPocket: indicatorSettings.autoFiboShowGoldenPocket !== false,
                showOteZone: Boolean(indicatorSettings.autoFiboShowOteZone),
                labelAlign: indicatorSettings.autoFiboLabelAlign || 'left',
                showPctDistance: indicatorSettings.autoFiboShowPctDistance !== false,
                compactLabels: Boolean(indicatorSettings.autoFiboCompactLabels),
                showConfluence: indicatorSettings.autoFiboShowConfluence !== false,
                timeframeLabel: targetTf,
                isDark,
                currentPrice: effectivePx,
                walls: liveWalls,
                magnetZones: liveGodMode?.magnet_zones,
            });

            if (!result) {
                if (lastFiboSigRef.current !== '') {
                    lastFiboSigRef.current = '';
                    setFiboData(null);
                }
                return;
            }

            const confSig = result.levels
                .map(l => `${l.level}:${l.confluence?.badgeText || ''}`)
                .join(',');
            const sig = [
                result.highest,
                result.lowest,
                result.highTime,
                result.lowTime,
                result.isBullish ? 1 : 0,
                result.anchorMode,
                result.timeframeLabel,
                result.showCloud ? 1 : 0,
                result.cloudOpacity,
                result.labelAlign,
                result.showPctDistance ? 1 : 0,
                result.compactLabels ? 1 : 0,
                result.zones.map(z => z.id).join('+'),
                result.showPctDistance ? effectivePx : 0,
                confSig,
                isDark ? 1 : 0,
            ].join('|');

            if (sig === lastFiboSigRef.current) return;
            lastFiboSigRef.current = sig;
            setFiboData(result);
        };

        const computeAutoFibo = () => {
            if (isCancelled || document.hidden) return;
            const chartCandles = allCandlesRef.current;
            if (!chartCandles || chartCandles.length < 2) {
                if (lastFiboSigRef.current !== '') {
                    lastFiboSigRef.current = '';
                    setFiboData(null);
                }
                return;
            }

            const now = Date.now();
            const confluenceBucket = Math.floor(now / 1500);
            const versionChanged = lastVersion !== candlesVersionRef.current;
            const bucketChanged = confluenceBucket !== lastConfluenceBucket;
            if (!versionChanged && !bucketChanged) return;
            lastVersion = candlesVersionRef.current;
            lastConfluenceBucket = confluenceBucket;

            if (!isMtf) {
                runFiboWithSource(chartCandles);
                return;
            }

            const reconcileAndRunMtf = (htfCandles: any[]) => {
                const latestChartBar = chartCandles[chartCandles.length - 1];
                const htfCopy = htfCandles.slice();
                if (latestChartBar && htfCopy.length > 0) {
                    const lastHtf = { ...htfCopy[htfCopy.length - 1] };
                    const livePx = autoFiboLiveRef.current.currentPrice || latestChartBar.close;
                    lastHtf.high = Math.max(lastHtf.high, livePx);
                    lastHtf.low = Math.min(lastHtf.low, livePx);
                    lastHtf.close = livePx;
                    htfCopy[htfCopy.length - 1] = lastHtf;
                }
                runFiboWithSource(htfCopy);
            };

            const cacheKey = `${exchange}:${symbol.toUpperCase()}:${targetTf}`;
            const cached = htfCandlesCacheRef.current[cacheKey];
            if (cached && cached.candles.length >= 2) {
                // Always render immediately from cached HTF candles (even while refreshing in background)
                reconcileAndRunMtf(cached.candles);
                if (now - cached.lastFetch < 30000) return;
            }

            if (htfFiboInFlightRef.current.has(cacheKey)) return;
            htfFiboInFlightRef.current.add(cacheKey);

            const reqSym = symbol.toUpperCase();
            const reqEx = exchange;
            const reqInt = interval;
            const fetchLimit = Math.min(1000, Math.max(safeLookback + 20, 200));
            marketDepthService.getOHLCV(reqSym, reqEx, targetTf, fetchLimit)
                .then((fetched) => {
                    if (
                        isCancelled ||
                        activeSymbolRef.current.toUpperCase() !== reqSym ||
                        activeExchangeRef.current !== reqEx ||
                        activeIntervalRef.current !== reqInt
                    ) return;
                    const formatted = sanitizeAndSortCandles(Array.isArray(fetched) ? fetched : []);
                    htfCandlesCacheRef.current[cacheKey] = { candles: formatted, lastFetch: Date.now() };
                    if (formatted.length >= 2) {
                        reconcileAndRunMtf(formatted);
                    }
                })
                .catch(() => {})
                .finally(() => {
                    htfFiboInFlightRef.current.delete(cacheKey);
                });
        };

        lastFiboSigRef.current = '';
        const cleanup = startStaggeredInterval(
            computeAutoFibo,
            Math.round((isThermalGuard ? 1500 : 600) * thermalIntervalScale),
            staggerDelayMs
        );
        return () => {
            isCancelled = true;
            cleanup();
        };
    }, [
        indicatorSettings.showAutoFibo,
        indicatorSettings.autoFiboLookback,
        indicatorSettings.autoFiboAnchorMode,
        indicatorSettings.autoFiboPivotDepth,
        indicatorSettings.autoFiboTimeframe,
        indicatorSettings.autoFiboPreset,
        indicatorSettings.autoFiboShowRetracements,
        indicatorSettings.autoFiboShowExtensions,
        indicatorSettings.autoFiboShowCloud,
        indicatorSettings.autoFiboCloudOpacity,
        indicatorSettings.autoFiboShowGoldenPocket,
        indicatorSettings.autoFiboShowOteZone,
        indicatorSettings.autoFiboLabelAlign,
        indicatorSettings.autoFiboShowPctDistance,
        indicatorSettings.autoFiboCompactLabels,
        indicatorSettings.autoFiboShowConfluence,
        candlesReadyTick,
        symbol,
        exchange,
        interval,
        isDark,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);

    // Real-Time EMA Pro Cross & Price Reclaim/Rejection Alerts
    useEffect(() => {
        if (!indicatorSettings.showEMA || !indicatorSettings.emaEnableAlerts || !emaCloudData?.telemetry || currentPrice <= 0) {
            prevEmaAlertPriceRef.current = currentPrice > 0 ? currentPrice : 0;
            return;
        }
        const telemetry = emaCloudData.telemetry;
        if (telemetry.lastCross) {
            const crossSig = `${telemetry.lastCross.time}:${telemetry.lastCross.type}:${telemetry.lastCross.label}`;
            if (lastAlertedEmaCrossRef.current && lastAlertedEmaCrossRef.current !== crossSig) {
                playEmaProAlertSound(telemetry.lastCross.type === 'golden' ? 'up' : 'down', true);
                toast(`${telemetry.lastCross.type === 'golden' ? '✨' : '💀'} ${symbol.toUpperCase()} (${interval}) ${telemetry.maType} ${telemetry.lastCross.label} @ ${formatDisplayPrice(telemetry.lastCross.price)}`, {
                    duration: 5000,
                });
            }
            lastAlertedEmaCrossRef.current = crossSig;
        }

        const prev = prevEmaAlertPriceRef.current;
        prevEmaAlertPriceRef.current = currentPrice;
        if (!prev || prev <= 0) return;

        const evt = detectEmaPriceCrossAlert(prev, currentPrice, telemetry.lines, emaAlertCooldownRef.current, Date.now(), 60000);
        if (evt) {
            playEmaProAlertSound(evt.direction, false);
            toast(`${evt.direction === 'up' ? '▲' : '▼'} ${symbol.toUpperCase()} ${evt.kind === 'reclaim' ? 'reclaimed' : 'rejected'} ${telemetry.maType} ${evt.label} @ ${formatDisplayPrice(evt.price)}`, {
                icon: evt.direction === 'up' ? '📈' : '📉',
                duration: 4500,
            });
        }
    }, [currentPrice, emaCloudData, indicatorSettings.showEMA, indicatorSettings.emaEnableAlerts, symbol, interval]);

    // Real-Time Auto Fibo Touch / Breakout Alerts
    useEffect(() => {
        if (!indicatorSettings.showAutoFibo || !indicatorSettings.autoFiboEnableAlerts || !fiboData || currentPrice <= 0) {
            prevFiboAlertPriceRef.current = currentPrice > 0 ? currentPrice : 0;
            return;
        }
        const prev = prevFiboAlertPriceRef.current;
        prevFiboAlertPriceRef.current = currentPrice;
        if (!prev || prev <= 0) return;

        const evt = detectFiboLevelCross(
            prev,
            currentPrice,
            fiboData.levels,
            fiboAlertCooldownRef.current,
            Date.now(),
            60000
        );
        if (evt) {
            playAutoFiboAlertSound(evt.direction, evt.isExtension);
            const arrow = evt.direction === 'up' ? '▲' : '▼';
            toast(`${arrow} ${symbol.toUpperCase()} (${fiboData.timeframeLabel}) touched Fibo ${evt.title} @ ${formatDisplayPrice(evt.price)}`, {
                icon: evt.isExtension ? '🎯' : '📐',
                duration: 4500,
            });
        }
    }, [
        currentPrice,
        fiboData,
        indicatorSettings.showAutoFibo,
        indicatorSettings.autoFiboEnableAlerts,
        symbol,
    ]);

    // Real-Time SMC Pro Structure (CHoCH / BOS / Trap) & OB/Breaker Tap Alerts
    useEffect(() => {
        if (!indicatorSettings.showSMC || !indicatorSettings.smcEnableAlerts || !smcData || !smcProData || currentPrice <= 0) {
            prevSmcAlertPriceRef.current = currentPrice > 0 ? currentPrice : 0;
            return;
        }
        const prev = prevSmcAlertPriceRef.current;
        prevSmcAlertPriceRef.current = currentPrice;

        const evt = detectSmcProAlert(
            smcData,
            smcProData,
            prev,
            currentPrice,
            lastAlertedSmcStructRef,
            smcAlertCooldownRef.current,
            Date.now(),
            60000
        );
        if (evt) {
            playSmcProAlertSound(evt.direction, evt.kind === 'choch' || evt.kind === 'trap');
            toast(`${evt.direction === 'up' ? '▲' : '▼'} ${symbol.toUpperCase()} (${interval}) ${evt.title} @ ${formatDisplayPrice(evt.price)}`, {
                icon: evt.kind === 'trap' ? '⚠️' : evt.kind === 'poi_tap' ? '🧱' : '🏛️',
                duration: 4500,
            });
        }
    }, [
        currentPrice,
        smcData,
        smcProData,
        indicatorSettings.showSMC,
        indicatorSettings.smcEnableAlerts,
        symbol,
        interval,
    ]);

    // Ichimoku Cloud Pro Calculation (Live WebSocket ticks + L2 Wall Confluence + Alerts)
    useEffect(() => {
        if (!indicatorSettings.showIchimoku) {
            ichimokuInitedRef.current = false;
            setIchimokuData(null);
            return;
        }

        let isCancelled = false;
        let lastVersion = -1;
        let lastConfBucket = -1;

        const runIchimokuCalc = (force: boolean = false) => {
            if (isCancelled || (!force && document.hidden)) return;
            const data = allCandlesRef.current;
            if (!data || data.length === 0) {
                setIchimokuData(null);
                return;
            }
            const confBucket = Math.floor(Date.now() / 3000);
            const useConf = Boolean(isProUser && indicatorSettings.ichimokuShowConfluence !== false);
            if (!force && lastVersion === candlesVersionRef.current && (!useConf || lastConfBucket === confBucket)) {
                return;
            }
            lastVersion = candlesVersionRef.current;
            lastConfBucket = confBucket;

            const liveState = autoFiboLiveRef.current;
            const result = calculateIchimokuPro(data, {
                tenkanPeriod: indicatorSettings.tenkanPeriod,
                kijunPeriod: indicatorSettings.kijunPeriod,
                senkouBPeriod: indicatorSettings.senkouBPeriod,
                displacement: indicatorSettings.displacement,
                isDark,
                showConfluence: useConf,
                walls: liveState?.walls || [],
                magnetZones: liveState?.godModeData?.magnet_zones || [],
            });
            setIchimokuData(result);

            if (indicatorSettings.ichimokuEnableAlerts && result.signals.length > 0) {
                const liveSignals = result.signals.filter((s) => s.plotOffsetBars === 0);
                if (liveSignals.length > 0) {
                    const latestSig = liveSignals[liveSignals.length - 1];
                    const isFresh = result.points.length - 1 - latestSig.barIndex <= 1;
                    if (isFresh) {
                        const alertKey = `${latestSig.time}:${latestSig.kind}`;
                        if (!ichimokuInitedRef.current) {
                            lastAlertedIchimokuSigRef.current = alertKey;
                        } else if (lastAlertedIchimokuSigRef.current !== alertKey) {
                            lastAlertedIchimokuSigRef.current = alertKey;
                            playIchimokuAlertSound(latestSig.side, latestSig.grade === 'STRONG');
                            const msg = `${symbol.toUpperCase()} (${interval}) · Ichimoku ${latestSig.label} [${latestSig.grade}] @ ${formatDisplayPrice(latestSig.price)}`;
                            if (latestSig.side === 'buy') {
                                toast.success(msg, { duration: 4000 });
                            } else {
                                toast.error(msg, { duration: 4000 });
                            }
                        }
                    }
                }
            }
            ichimokuInitedRef.current = true;
        };

        runIchimokuCalc(true);

        const cleanup = startStaggeredInterval(
            () => runIchimokuCalc(false),
            Math.round((isThermalGuard ? 1800 : 900) * thermalIntervalScale),
            staggerDelayMs
        );
        return () => {
            isCancelled = true;
            cleanup();
        };
    }, [
        indicatorSettings.showIchimoku,
        indicatorSettings.tenkanPeriod,
        indicatorSettings.kijunPeriod,
        indicatorSettings.senkouBPeriod,
        indicatorSettings.displacement,
        indicatorSettings.ichimokuShowConfluence,
        indicatorSettings.ichimokuEnableAlerts,
        candlesReadyTick,
        isDark,
        isProUser,
        symbol,
        interval,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs,
    ]);

    // Adaptive Trend Finder Pro Calculation (Multi-Period Adaptive + Signals + MTF Confluence + Alerts)
    useEffect(() => {
        if (!indicatorSettings.showTrendFinder) {
            setTrendFinderData(null);
            setTrendFinderMtfData(null);
            trendFinderInitedRef.current = false;
            return;
        }

        let isCancelled = false;
        let lastVersion = -1;

        const syncMtfConfluence = (ltfResult: TrendFinderResult) => {
            if (indicatorSettings.trendFinderShowMtf === false) {
                setTrendFinderMtfData(null);
                return;
            }
            const configuredTf = indicatorSettings.trendFinderMtfTimeframe || 'auto';
            const htf = configuredTf === 'auto' ? getDefaultMtfTimeframe(interval) : configuredTf;
            if (!htf || htf === interval) {
                setTrendFinderMtfData(null);
                return;
            }
            const mode = indicatorSettings.trendFinderMode || 'auto';
            const cacheKey = `${exchange}:${symbol.toUpperCase()}:${htf}`;
            const cached = htfCandlesCacheRef.current[cacheKey];
            const now = Date.now();
            if (cached && now - cached.lastFetch < 60000 && cached.candles.length >= 20) {
                const conf = evaluateMtfTrendConfluence(
                    ltfResult.trendDirection,
                    cached.candles,
                    htf,
                    indicatorSettings.trendFinderLookback,
                    indicatorSettings.trendFinderDev,
                    indicatorSettings.trendFinderThreshold,
                    mode
                );
                if (!isCancelled) setTrendFinderMtfData(conf);
                return;
            }

            const reqSym = symbol.toUpperCase();
            const reqEx = exchange;
            const reqInt = interval;
            marketDepthService.getOHLCV(reqSym, reqEx, htf, 300)
                .then((fetched) => {
                    if (
                        isCancelled ||
                        activeSymbolRef.current.toUpperCase() !== reqSym ||
                        activeExchangeRef.current !== reqEx ||
                        activeIntervalRef.current !== reqInt
                    ) return;
                    const formatted = sanitizeAndSortCandles(Array.isArray(fetched) ? fetched : []);
                    htfCandlesCacheRef.current[cacheKey] = { candles: formatted, lastFetch: Date.now() };
                    const conf = evaluateMtfTrendConfluence(
                        ltfResult.trendDirection,
                        formatted,
                        htf,
                        indicatorSettings.trendFinderLookback,
                        indicatorSettings.trendFinderDev,
                        indicatorSettings.trendFinderThreshold,
                        mode
                    );
                    if (!isCancelled) setTrendFinderMtfData(conf);
                })
                .catch(() => {});
        };

        const runTrendFinderCalc = (force: boolean = false) => {
            if (isCancelled || (!force && document.hidden)) return;
            const candles = allCandlesRef.current;
            if (!candles || candles.length === 0) {
                setTrendFinderData(null);
                setTrendFinderMtfData(null);
                return;
            }
            if (!force && lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;

            const result = calculateAdaptiveTrendFinder(
                candles,
                indicatorSettings.trendFinderLookback,
                indicatorSettings.trendFinderDev,
                indicatorSettings.trendFinderThreshold,
                indicatorSettings.enableTrendFinderVolumeFilter,
                indicatorSettings.trendFinderVolumeMultiplier,
                indicatorSettings.trendFinderMode || 'auto'
            );
            setTrendFinderData(result);

            if (result) {
                syncMtfConfluence(result);

                // Sound + toast alert once per newly triggered live signal
                if (indicatorSettings.trendFinderEnableAlerts && result.signals.length > 0) {
                    const latestSig = result.signals[result.signals.length - 1];
                    const isFresh = result.points.length - 1 - latestSig.barIndex <= 1;
                    if (isFresh) {
                        const alertKey = `${latestSig.time}:${latestSig.kind}`;
                        if (!trendFinderInitedRef.current) {
                            lastAlertedTrendSigRef.current = alertKey;
                        } else if (lastAlertedTrendSigRef.current !== alertKey) {
                            lastAlertedTrendSigRef.current = alertKey;
                            playTrendSignalSound(latestSig.side, latestSig.grade);
                            const label = latestSig.kind.replace('_', ' ');
                            const msg = `${symbol.toUpperCase()} (${interval}) · Adaptive Trend ${label} [${latestSig.grade}] @ ${formatDisplayPrice(latestSig.entry)}`;
                            if (latestSig.side === 'buy') {
                                toast.success(msg, { duration: 4000 });
                            } else {
                                toast.error(msg, { duration: 4000 });
                            }
                        }
                    }
                }
                trendFinderInitedRef.current = true;
            } else {
                setTrendFinderMtfData(null);
            }
        };

        // Run immediately when toggled on, settings changed, or history loaded
        runTrendFinderCalc(true);

        const cleanup = startStaggeredInterval(
            () => runTrendFinderCalc(false),
            Math.round((isThermalGuard ? 2000 : 1000) * thermalIntervalScale),
            staggerDelayMs
        );
        return () => {
            isCancelled = true;
            cleanup();
        };
    }, [
        indicatorSettings.showTrendFinder,
        indicatorSettings.trendFinderMode,
        indicatorSettings.trendFinderLookback,
        indicatorSettings.trendFinderDev,
        indicatorSettings.trendFinderThreshold,
        indicatorSettings.enableTrendFinderVolumeFilter,
        indicatorSettings.trendFinderVolumeMultiplier,
        indicatorSettings.trendFinderShowMtf,
        indicatorSettings.trendFinderMtfTimeframe,
        indicatorSettings.trendFinderEnableAlerts,
        candlesReadyTick,
        symbol,
        exchange,
        interval,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs,
        formatDisplayPrice
    ]);

    // Auto Trading Zone & Breakout/Breakdown Pro Calculation (Active Zone + Squeeze + Fakeout Trap + MTF + L2 Boost + Alerts)
    useEffect(() => {
        if (!indicatorSettings.showTradingZone) {
            setTradingZoneData(null, '');
            setTradingZoneMtfData(null, '');
            tradingZoneInitedRef.current = false;
            tradingZoneContextKeyRef.current = '';
            tradingZoneParamKeyRef.current = '';
            lastAlertedTradingZoneRef.current = '';
            lastTradingZoneSigRef.current = '';
            lastTradingZoneMtfSigRef.current = '';
            cachedHtfZoneRef.current = null;
            return;
        }

        const tzLookback = indicatorSettings.tradingZoneLookback ?? 80;
        const tzSensitivity = indicatorSettings.tradingZoneSensitivity || 'balanced';
        const tzAtrMult = indicatorSettings.tradingZoneAtrMult ?? 0.45;
        const tzConfirmOnClose = indicatorSettings.tradingZoneConfirmOnClose !== false;
        const tzIncludeHistorical = Boolean(indicatorSettings.tradingZoneShowHistorical);
        const tzUseL2 = isProUser && indicatorSettings.tradingZoneL2Confluence !== false;
        const tzUseCvd = isProUser && indicatorSettings.tradingZoneCvdFusion !== false;
        const tzUseLiq = isProUser && indicatorSettings.tradingZoneLiqFusion !== false;
        const tzUseLiveForce = isProUser && indicatorSettings.tradingZoneLiveForceArrow !== false;
        const tzUseSlClusters = isProUser && indicatorSettings.tradingZoneShowSlClusters !== false;
        const tzUseFpConfirm = isProUser && indicatorSettings.tradingZoneFootprintConfirm !== false;
        const tzUseSpikeShield = isProUser && indicatorSettings.tradingZoneSpikeShield !== false;
        const tzUseSpikeNews = isProUser && indicatorSettings.tradingZoneSpikeNewsMarkers !== false;

        const ctxKey = `${exchange}:${symbol.toUpperCase()}:${interval}`;
        const coreParamKey = `${tzLookback}:${tzSensitivity}:${tzAtrMult}:${tzConfirmOnClose ? 1 : 0}`;
        if (tradingZoneContextKeyRef.current !== ctxKey) {
            tradingZoneContextKeyRef.current = ctxKey;
            tradingZoneParamKeyRef.current = coreParamKey;
            tradingZoneInitedRef.current = false;
            lastAlertedTradingZoneRef.current = '';
            lastTradingZoneSigRef.current = '';
            lastTradingZoneMtfSigRef.current = '';
            cachedHtfZoneRef.current = null;
            latestTradingZoneResultRef.current = null;
            setTradingZoneData(null, '');
            setTradingZoneMtfData(null, '');
        } else if (tradingZoneParamKeyRef.current !== coreParamKey) {
            // Re-arm alert baseline ONLY when core detection parameters change (NOT on scrollback/tab-resume/split-chart switch/display toggles)
            tradingZoneParamKeyRef.current = coreParamKey;
            tradingZoneInitedRef.current = false;
            lastTradingZoneSigRef.current = '';
            lastTradingZoneMtfSigRef.current = '';
            cachedHtfZoneRef.current = null;
        }

        let isCancelled = false;
        let lastVersion = -1;
        let lastCalcAt = 0;
        let lastOfSig = '';

        const resolveStrictlyHigherTf = (chartInt: string, configured: string): string | null => {
            const chartSec = intervalToSec(chartInt);
            const ladder = ['15m', '1h', '4h', '1d', '1w'];
            if (configured === 'auto') {
                const autoMap: Record<string, string | null> = {
                    '1s': '1m',
                    '5s': '1m',
                    '15s': '5m',
                    '30s': '5m',
                    '1m': '15m',
                    '3m': '15m',
                    '5m': '1h',
                    '15m': '4h',
                    '30m': '4h',
                    '45m': '4h',
                    '1h': '4h',
                    '2h': '1d',
                    '4h': '1d',
                    '6h': '1d',
                    '12h': '1d',
                    '1d': '1w',
                    '1w': null,
                    '1M': null,
                };
                const mapped = chartInt in autoMap ? autoMap[chartInt] : null;
                if (mapped && intervalToSec(mapped) > chartSec) return mapped;
                const next = ladder.find((tf) => intervalToSec(tf) > chartSec);
                return next || null;
            }
            if (intervalToSec(configured) > chartSec) return configured;
            // Auto-bump manual TF if user chose a timeframe <= chart interval
            const bumped = ladder.find((tf) => intervalToSec(tf) > chartSec);
            return bumped || null;
        };

        const emitMtfIfChanged = (conf: TradingZoneMtfConfluence | null) => {
            const mtfSig = conf
                ? `${ctxKey}|${conf.timeframe}|${conf.state}|${conf.alignment}|${conf.zoneTop.toPrecision(7)}|${conf.zoneBottom.toPrecision(7)}|${conf.poc.toPrecision(7)}|${conf.biasPct}|${conf.summary}`
                : `${ctxKey}|null`;
            if (mtfSig === lastTradingZoneMtfSigRef.current) return;
            lastTradingZoneMtfSigRef.current = mtfSig;
            setTradingZoneMtfData(conf, ctxKey);
        };

        const evaluateCachedHtf = (ltfResult: TradingZoneResult, rawHtfCandles: any[], htf: string, cacheKey: string) => {
            if (!Array.isArray(rawHtfCandles) || rawHtfCandles.length < 20) {
                emitMtfIfChanged(null);
                return;
            }
            // Reconcile last HTF candle with live price without mutating shared cache array
            const lastRaw = rawHtfCandles[rawHtfCandles.length - 1];
            const livePx = ltfResult.currentPrice;
            const recHigh = livePx > 0 ? Math.max(Number(lastRaw.high), livePx) : Number(lastRaw.high);
            const recLow = livePx > 0 ? Math.min(Number(lastRaw.low), livePx) : Number(lastRaw.low);
            const recClose = livePx > 0 ? livePx : Number(lastRaw.close);
            const lastBarTime = Number(lastRaw.time || 0);
            const configSig = `${Math.min(tzLookback, 120)}:${tzSensitivity}:${tzAtrMult}:${tzConfirmOnClose ? 1 : 0}`;

            const cachedHtf = cachedHtfZoneRef.current;
            let htfResult: TradingZoneResult | null;
            const quantizedClose = recClose > 0 ? Number(recClose.toPrecision(6)) : 0;
            const quantizedHigh = recHigh > 0 ? Number(recHigh.toPrecision(6)) : 0;
            const quantizedLow = recLow > 0 ? Number(recLow.toPrecision(6)) : 0;

            if (
                cachedHtf &&
                cachedHtf.cacheKey === cacheKey &&
                cachedHtf.lastBarTime === lastBarTime &&
                cachedHtf.configSig === configSig &&
                cachedHtf.lastBarHigh === quantizedHigh &&
                cachedHtf.lastBarLow === quantizedLow &&
                cachedHtf.lastBarClose === quantizedClose
            ) {
                htfResult = cachedHtf.htfResult;
            } else {
                const htfCopy = rawHtfCandles.slice();
                htfCopy[htfCopy.length - 1] = {
                    ...lastRaw,
                    high: recHigh,
                    low: recLow,
                    close: recClose,
                };
                htfResult = calculateTradingZonePro(htfCopy, {
                    lookback: Math.min(tzLookback, 120),
                    sensitivity: tzSensitivity,
                    atrMultiplier: tzAtrMult,
                    includeHistorical: false,
                    confirmOnClose: tzConfirmOnClose,
                });
                cachedHtfZoneRef.current = {
                    cacheKey,
                    lastBarTime,
                    lastBarHigh: quantizedHigh,
                    lastBarLow: quantizedLow,
                    lastBarClose: quantizedClose,
                    configSig,
                    htfResult,
                };
            }

            const conf = evaluateMtfTradingZoneFromResult(ltfResult, htfResult, htf);
            if (!isCancelled) emitMtfIfChanged(conf);
        };

        const syncMtfZone = (ltfResult: TradingZoneResult) => {
            if (!isProUser || indicatorSettings.tradingZoneShowMtf === false) {
                emitMtfIfChanged(null);
                return;
            }
            const configuredTf = indicatorSettings.tradingZoneMtfTimeframe || 'auto';
            const htf = resolveStrictlyHigherTf(interval, configuredTf);
            if (!htf || htf === interval) {
                emitMtfIfChanged(null);
                return;
            }
            const cacheKey = `${exchange}:${symbol.toUpperCase()}:${htf}`;
            const cached = htfCandlesCacheRef.current[cacheKey];
            const now = Date.now();
            if (cached && now - cached.lastFetch < 60000) {
                evaluateCachedHtf(ltfResult, cached.candles, htf, cacheKey);
                return;
            }

            if (tradingZoneHtfInFlightRef.current.has(cacheKey)) {
                return;
            }
            tradingZoneHtfInFlightRef.current.add(cacheKey);

            const reqSym = symbol.toUpperCase();
            const reqEx = exchange;
            const reqInt = interval;
            marketDepthService.getOHLCV(reqSym, reqEx, htf, 240)
                .then((fetched) => {
                    if (
                        isCancelled ||
                        activeSymbolRef.current.toUpperCase() !== reqSym ||
                        activeExchangeRef.current !== reqEx ||
                        activeIntervalRef.current !== reqInt
                    ) return;
                    const formatted = sanitizeAndSortCandles(Array.isArray(fetched) ? fetched : []);
                    htfCandlesCacheRef.current[cacheKey] = { candles: formatted, lastFetch: Date.now() };
                    const latestLtf = latestTradingZoneResultRef.current || ltfResult;
                    evaluateCachedHtf(latestLtf, formatted, htf, cacheKey);
                })
                .catch(() => {
                    if (
                        isCancelled ||
                        activeSymbolRef.current.toUpperCase() !== reqSym ||
                        activeExchangeRef.current !== reqEx
                    ) return;
                    // Short backoff (15s) on error so we don't spam the API every second
                    htfCandlesCacheRef.current[cacheKey] = {
                        candles: cached?.candles || [],
                        lastFetch: Date.now() - 45000,
                    };
                })
                .finally(() => {
                    tradingZoneHtfInFlightRef.current.delete(cacheKey);
                });
        };

        const runTradingZoneCalc = (force: boolean = false) => {
            if (isCancelled || (!force && document.hidden)) return;
            const candles = allCandlesRef.current;
            if (!candles || candles.length < 20) {
                if (lastTradingZoneSigRef.current !== '') {
                    lastTradingZoneSigRef.current = '';
                    lastTradingZoneMtfSigRef.current = '';
                    setTradingZoneData(null, '');
                    setTradingZoneMtfData(null, '');
                }
                return;
            }
            const now = Date.now();
            const l2RefreshMs = isThermalGuard ? 8000 : 4000;
            const cvdArr = tzUseCvd ? cvdDataRef.current : null;
            const cvdLen = Array.isArray(cvdArr) ? cvdArr.length : 0;
            const cvdLast = cvdLen > 0 ? Number(cvdArr![cvdLen - 1]?.value ?? 0) : 0;
            const cvdPrev = cvdLen > 5 ? Number(cvdArr![cvdLen - 6]?.value ?? 0) : 0;
            const gmLive = (tzUseLiq || tzUseCvd) ? autoFiboLiveRef.current.godModeData : null;
            const gmPools = tzUseLiq && Array.isArray(gmLive?.liquidation_pools) ? gmLive!.liquidation_pools! : [];
            const gmPoolsLen = gmPools.length;
            let gmPoolsUsdSum = 0;
            for (let i = 0; i < Math.min(gmPoolsLen, 12); i++) {
                gmPoolsUsdSum += Number(gmPools[i]?.estimated_usd || 0) - Number(gmPools[i]?.depleted_usd || 0);
            }
            const gmSummary = tzUseLiq ? gmLive?.liquidation_pool_summary : null;
            const gmShortPx = Number(gmSummary?.nearest_short_pool?.price || 0);
            const gmLongPx = Number(gmSummary?.nearest_long_pool?.price || 0);
            const gmShortTot = Math.round(Number(gmSummary?.total_short_liq_usd || 0) / 1000);
            const gmLongTot = Math.round(Number(gmSummary?.total_long_liq_usd || 0) / 1000);
            const gmDiv = tzUseCvd ? (gmLive?.candle_orderflow?.divergence || '') : '';
            const gmBias = tzUseCvd ? (gmLive?.candle_orderflow?.close_bias || '') : '';
            const gmPhase = tzUseCvd ? (gmLive?.candle_orderflow?.phase || '') : '';
            const liveForceSnap = tzUseLiveForce ? (liveForceRef?.current ?? null) : null;
            const lfSig = liveForceSnap && liveForceSnap.sourceStatus !== 'OFFLINE'
                ? `${liveForceSnap.sourceStatus}:${liveForceSnap.regime}:${Math.round(liveForceSnap.netScore / 5)}`
                : '0';
            const slClusterSnap = tzUseSlClusters ? (slClustersRef?.current ?? null) : null;
            const slSig = slClusterSnap
                ? `${slClusterSnap.magnetDirection}:${slClusterSnap.latestSweep?.id || ''}:${Math.round(slClusterSnap.totalAboveUsd / 10000)}:${Math.round(slClusterSnap.totalBelowUsd / 10000)}`
                : '0';
            const fpVerdictSnap = tzUseFpConfirm ? (footprintVerdictRef?.current ?? null) : null;
            const fpSig = fpVerdictSnap && fpVerdictSnap.isRealCluster
                ? `${fpVerdictSnap.verdict}:${fpVerdictSnap.scoreAdj}:${fpVerdictSnap.pocPosition}:${Math.round(fpVerdictSnap.deltaFinishPct / 5)}`
                : '0';
            const spikeNewsSnap = (tzUseSpikeShield || tzUseSpikeNews) ? (spikeNewsRef?.current ?? null) : null;
            const spikeNewsSig = spikeNewsSnap
                ? `${spikeNewsSnap.fetchedAt}:${spikeNewsSnap.macroEvents.length}:${spikeNewsSnap.newsItems.length}`
                : '0';
            const ofSig = isProUser
                ? `${tzUseCvd ? 1 : 0}:${cvdLen}:${cvdLast.toFixed(2)}:${cvdPrev.toFixed(2)}:${cvdMetaRef.current?.divergence || ''}:${gmDiv}:${gmBias}:${gmPhase}|${tzUseLiq ? 1 : 0}:${gmPoolsLen}:${Math.round(gmPoolsUsdSum / 1000)}:${gmShortPx.toPrecision(5)}:${gmLongPx.toPrecision(5)}:${gmShortTot}:${gmLongTot}|${tzUseLiveForce ? 1 : 0}:${lfSig}|${tzUseSlClusters ? 1 : 0}:${slSig}|${tzUseFpConfirm ? 1 : 0}:${fpSig}|${tzUseSpikeShield ? 1 : 0}:${tzUseSpikeNews ? 1 : 0}:${spikeNewsSig}`
                : '';
            // Refresh on candle version change, opportunistic Order-Flow change, or throttled L2 interval
            if (
                !force &&
                lastVersion === candlesVersionRef.current &&
                ofSig === lastOfSig &&
                (!tzUseL2 || now - lastCalcAt < l2RefreshMs)
            ) {
                return;
            }
            lastVersion = candlesVersionRef.current;
            lastCalcAt = now;
            lastOfSig = ofSig;

            const baseResult = calculateTradingZonePro(candles, {
                lookback: tzLookback,
                sensitivity: tzSensitivity,
                atrMultiplier: tzAtrMult,
                includeHistorical: tzIncludeHistorical,
                confirmOnClose: tzConfirmOnClose,
                orderbook: tzUseL2 ? liveOrderbookRef.current : null,
            });
            let result = isProUser && (tzUseCvd || tzUseLiq || tzUseLiveForce || tzUseSlClusters || tzUseFpConfirm)
                ? applyTradingZoneOrderFlowFusion(baseResult, {
                    cvdData: tzUseCvd ? cvdDataRef.current : null,
                    cvdMeta: tzUseCvd ? cvdMetaRef.current : null,
                    godModeData: (tzUseLiq || tzUseCvd) ? autoFiboLiveRef.current.godModeData : null,
                    enableCvd: tzUseCvd,
                    enableLiq: tzUseLiq,
                    enableLiveForce: tzUseLiveForce,
                    liveForce: liveForceSnap,
                    enableSlClusters: tzUseSlClusters,
                    slClusterMap: slClusterSnap,
                    enableFootprintConfirm: tzUseFpConfirm,
                    footprintVerdict: fpVerdictSnap,
                    candles,
                    timeframe: interval,
                })
                : baseResult;

            if (result && isProUser && (tzUseSpikeShield || tzUseSpikeNews)) {
                const spikeHazard = computeSpikeHazard({
                    candles,
                    currentPrice: result.currentPrice,
                    atr: result.atr,
                    squeezeScore: result.squeezeScore,
                    isSqueezing: result.isSqueezing,
                    orderbook: tzUseL2 ? liveOrderbookRef.current : null,
                    liveForce: liveForceSnap,
                    slClusterMap: slClusterSnap,
                    godModeData: tzUseLiq ? autoFiboLiveRef.current.godModeData : null,
                    macroEvents: spikeNewsSnap?.macroEvents,
                    newsItems: spikeNewsSnap?.newsItems,
                    enableNewsMarkers: tzUseSpikeNews,
                });
                result = { ...result, spikeHazard };
            }
            latestTradingZoneResultRef.current = result;

            if (result) {
                const az = result.activeZone;
                const of = result.orderFlowFusion;
                const tzSig = [
                    ctxKey,
                    result.state,
                    result.livePreviewState || '',
                    result.confirmationScore,
                    result.biasPct,
                    result.squeezeScore,
                    result.volumeRatio,
                    result.pricePositionPct,
                    result.currentPrice.toPrecision(7),
                    az.startTime,
                    az.endTime,
                    az.top.toPrecision(7),
                    az.bottom.toPrecision(7),
                    az.poc.toPrecision(7),
                    az.vah.toPrecision(7),
                    az.val.toPrecision(7),
                    az.qualityScore,
                    az.upperTouches,
                    az.lowerTouches,
                    result.breakoutZone.triggerPrice.toPrecision(7),
                    result.breakdownZone.triggerPrice.toPrecision(7),
                    result.breakoutTargets.tp1.toPrecision(7),
                    result.breakdownTargets.tp1.toPrecision(7),
                    result.l2Confluence.active ? `${result.l2Confluence.bidWallUsd}:${result.l2Confluence.askWallUsd}:${result.l2Confluence.imbalancePct}` : '0',
                    of?.active ? `${of.cvdStatus}:${of.cvdLabel}:${of.liqFlag}:${of.liqLabel}:${of.aboveLiqUsd}:${of.belowLiqUsd}:${of.liveForceActive ? 1 : 0}:${of.liveForceFlag || ''}:${of.liveForceLabel || ''}:${of.slClustersActive ? 1 : 0}:${of.slMagnetDirection || ''}:${of.latestSlSweepLabel || ''}:${of.fpActive ? 1 : 0}:${of.fpVerdict || ''}:${of.fpScoreAdj ?? 0}:${of.fpLabel || ''}` : '0',
                    result.events.length,
                    result.latestEvent ? `${result.latestEvent.time}:${result.latestEvent.kind}:${result.latestEvent.confidence}` : '',
                    result.historicalZones.length,
                    result.spikeHazard
                        ? `${result.spikeHazard.hazardLevel}:${result.spikeHazard.hazardScore}:${result.spikeHazard.flashShockActive ? 1 : 0}:${result.spikeHazard.macroBlackoutActive ? 1 : 0}:${result.spikeHazard.dangerZones.length}:${result.spikeHazard.newsSpikeMarkers.map((m) => `${m.candleTime}:${m.category}:${m.reactionSignal}`).join(',')}`
                        : '0',
                ].join('|');

                if (tzSig !== lastTradingZoneSigRef.current) {
                    lastTradingZoneSigRef.current = tzSig;
                    setTradingZoneData(result, ctxKey);
                }

                syncMtfZone(result);

                // Sound + Toast alerts once per newly triggered Breakout / Breakdown / Fakeout / Coiling state
                if (tzEnableAlertsRef.current) {
                    const isTrapState =
                        result.state === 'FAKEOUT_BULL_TRAP' || result.state === 'FAKEOUT_BEAR_TRAP';
                    const alertableStates = [
                        'BREAKOUT_CONFIRMED',
                        'BREAKDOWN_CONFIRMED',
                        'FAKEOUT_BULL_TRAP',
                        'FAKEOUT_BEAR_TRAP',
                        'COILING',
                    ];
                    if (alertableStates.includes(result.state) && (!isTrapState || tzShowFakeoutsRef.current)) {
                        const stateToEventKind: Record<string, string> = {
                            BREAKOUT_CONFIRMED: 'BREAKOUT',
                            BREAKDOWN_CONFIRMED: 'BREAKDOWN',
                            FAKEOUT_BULL_TRAP: 'FAKEOUT_BULL_TRAP',
                            FAKEOUT_BEAR_TRAP: 'FAKEOUT_BEAR_TRAP',
                        };
                        const expectedKind = stateToEventKind[result.state];
                        const hasMatchingEvent =
                            Boolean(expectedKind) && result.latestEvent?.kind === expectedKind;
                        // Anchor COILING & no-event states to evaluatedBarTime / activeZone.startTime so they alert once per zone, not every tick
                        const bucketKey = hasMatchingEvent
                            ? String(result.latestEvent!.time)
                            : result.evaluatedBarTime
                                ? `bar:${result.evaluatedBarTime}`
                                : `zone:${result.activeZone.startTime}`;
                        const alertKey = `${symbol.toUpperCase()}:${interval}:${result.state}:${bucketKey}`;
                        if (!tradingZoneInitedRef.current) {
                            lastAlertedTradingZoneRef.current = alertKey;
                        } else if (lastAlertedTradingZoneRef.current !== alertKey) {
                            lastAlertedTradingZoneRef.current = alertKey;
                            const isBullish =
                                result.state === 'BREAKOUT_CONFIRMED' || result.state === 'FAKEOUT_BEAR_TRAP';
                            const grade = result.confirmationScore >= 78 ? 'A+' : result.confirmationScore >= 60 ? 'B' : 'C';
                            const soundSide =
                                result.state === 'COILING'
                                    ? (result.biasDirection === 'bearish' ? 'sell' : 'buy')
                                    : (isBullish ? 'buy' : 'sell');
                            playTrendSignalSound(soundSide, result.state === 'COILING' ? 'C' : grade);
                            const msg = `${symbol.toUpperCase()} (${interval}) · Trading Zone ${result.stateLabel} (${result.confirmationScore}%) @ ${formatDisplayPrice(result.currentPrice)}`;
                            if (result.state === 'COILING') {
                                toast(msg, { icon: '⚡', duration: 4000 });
                            } else if (isBullish) {
                                toast.success(msg, { duration: 4500 });
                            } else {
                                toast.error(msg, { duration: 4500 });
                            }
                        }
                    }

                    // Sudden Spike / Flash-Shock / Macro Blackout NO-TRADE warning toast (throttled per zone/bar)
                    const sh = result.spikeHazard;
                    if (tzUseSpikeShield && sh && sh.shouldVeto) {
                        const shKey = `${symbol.toUpperCase()}:${interval}:SPIKE_VETO:${sh.flashShockActive ? 'FLASH' : sh.macroBlackoutActive ? 'MACRO' : 'HAZARD'}:${result.evaluatedBarTime ?? result.activeZone.startTime}`;
                        if (tradingZoneInitedRef.current && lastAlertedTradingZoneRef.current !== shKey) {
                            lastAlertedTradingZoneRef.current = shKey;
                            const topReason = sh.reasons[0] ? ` · ${sh.reasons[0]}` : '';
                            toast.error(`${symbol.toUpperCase()} (${interval}) · ${sh.headline}${topReason}`, {
                                duration: 5000,
                            });
                        }
                    }
                }
                tradingZoneInitedRef.current = true;
            } else {
                if (lastTradingZoneSigRef.current !== '') {
                    lastTradingZoneSigRef.current = '';
                    lastTradingZoneMtfSigRef.current = '';
                    setTradingZoneData(null, '');
                    setTradingZoneMtfData(null, '');
                }
            }
        };

        runTradingZoneCalc(true);

        const cleanup = startStaggeredInterval(
            () => runTradingZoneCalc(false),
            Math.round((isThermalGuard ? 2000 : 1000) * thermalIntervalScale),
            staggerDelayMs
        );
        return () => {
            isCancelled = true;
            cleanup();
        };
    }, [
        indicatorSettings.showTradingZone,
        indicatorSettings.tradingZoneLookback,
        indicatorSettings.tradingZoneSensitivity,
        indicatorSettings.tradingZoneAtrMult,
        indicatorSettings.tradingZoneConfirmOnClose,
        indicatorSettings.tradingZoneShowHistorical,
        indicatorSettings.tradingZoneShowMtf,
        indicatorSettings.tradingZoneMtfTimeframe,
        indicatorSettings.tradingZoneL2Confluence,
        indicatorSettings.tradingZoneCvdFusion,
        indicatorSettings.tradingZoneLiqFusion,
        indicatorSettings.tradingZoneLiveForceArrow,
        indicatorSettings.tradingZoneShowSlClusters,
        indicatorSettings.tradingZoneFootprintConfirm,
        indicatorSettings.tradingZoneSpikeShield,
        indicatorSettings.tradingZoneSpikeNewsMarkers,
        candlesReadyTick,
        symbol,
        exchange,
        interval,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs,
        formatDisplayPrice,
        isProUser
    ]);
}
