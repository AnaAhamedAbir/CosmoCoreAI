import React, { useEffect, useMemo } from 'react';
import { marketDepthService } from '@/services/marketDepthService';
import type { IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { calculateSMC, DEFAULT_SMC_SETTINGS, type SMCResult } from '@/utils/smartMoneyConcepts';
import { buildSmcProOverlay, computeMtfSmcPoi, resolveSmcHtf, type SmcMtfPoi, type SmcProOverlayData } from '@/utils/smcPro';
import { calculateICTSuite, type ICTResult } from '@/utils/ictKillzones';
import { calculateLuxIctConcepts, type LuxIctResult } from '@/utils/luxIctConcepts';
import type { ICTPO3Data } from '@/components/features/market/ICTPO3Renderer';
import { calculateSupertrend, calculateMsbOb, calculateVWAPSD, reconcileHtfCandlesWithLive, type SupertrendDataPoint, type MsbObResult, type VWAPSDDataPoint } from '@/utils/indicators';
import { sanitizeAndSortCandles } from '@/utils/candleTime';
import { calculateQuantumAi, type QuantumAiResult } from '@/utils/quantumAi';
import { startStaggeredInterval } from '../orderFlowHelpers';

export interface UseChartStructureIndicatorsParams {
    symbol: string;
    exchange: string;
    interval: string;
    indicatorSettings: IndicatorSettings;
    isThermalGuard: boolean;
    thermalIntervalScale: number;
    staggerDelayMs: number;
    candlesReadyTick: number;
    vpvrData: any[];
    godModeData: any;
    allCandlesRef: React.MutableRefObject<any[]>;
    candlesVersionRef: React.MutableRefObject<number>;
    activeSymbolRef: React.MutableRefObject<string>;
    activeExchangeRef: React.MutableRefObject<string>;
    htfCandlesCacheRef: React.MutableRefObject<Record<string, { candles: any[]; lastFetch: number }>>;
    smcHtfInFlightRef: React.MutableRefObject<Set<string>>;
    smcDataRef: React.MutableRefObject<{ walls: any[]; cvdData: any[]; footprintData: any[]; currentPrice: number }>;
    autoFiboLiveRef: React.MutableRefObject<{ walls: any[]; godModeData: any; currentPrice: number }>;
    setSmcData: React.Dispatch<React.SetStateAction<SMCResult | null>>;
    setSmcProData: React.Dispatch<React.SetStateAction<SmcProOverlayData | null>>;
    setIctData: React.Dispatch<React.SetStateAction<ICTResult | null>>;
    setLuxIctData: React.Dispatch<React.SetStateAction<LuxIctResult | null>>;
    setIctPO3Data: React.Dispatch<React.SetStateAction<ICTPO3Data | null>>;
    setSupertrendData: React.Dispatch<React.SetStateAction<SupertrendDataPoint[]>>;
    setMsbObData: React.Dispatch<React.SetStateAction<MsbObResult | null>>;
    setQuantumAiData: React.Dispatch<React.SetStateAction<QuantumAiResult[]>>;
    setVwapSDData: React.Dispatch<React.SetStateAction<VWAPSDDataPoint[]>>;
}

export function useChartStructureIndicators({
    symbol,
    exchange,
    interval,
    indicatorSettings,
    isThermalGuard,
    thermalIntervalScale,
    staggerDelayMs,
    candlesReadyTick,
    vpvrData,
    godModeData,
    allCandlesRef,
    candlesVersionRef,
    activeSymbolRef,
    activeExchangeRef,
    htfCandlesCacheRef,
    smcHtfInFlightRef,
    smcDataRef,
    autoFiboLiveRef,
    setSmcData,
    setSmcProData,
    setIctData,
    setLuxIctData,
    setIctPO3Data,
    setSupertrendData,
    setMsbObData,
    setQuantumAiData,
    setVwapSDData,
}: UseChartStructureIndicatorsParams) {
    // SMC Calculation Effect (Base + Pro Overlays: Breakers/IFVG + OTE + MTF POI + L2 Confluence)
    useEffect(() => {
        if (!indicatorSettings.showSMC) {
            setSmcData(null);
            setSmcProData(null);
            return;
        }

        const smcSettings = {
            mode: indicatorSettings.smcMode,
            style: indicatorSettings.smcStyle,
            showInternals: indicatorSettings.smcShowInternals,
            internalBullFilter: indicatorSettings.smcInternalBullFilter,
            internalBearFilter: indicatorSettings.smcInternalBearFilter,
            confluenceFilter: indicatorSettings.smcConfluenceFilter,
            showSwing: indicatorSettings.smcShowSwing,
            swingBullFilter: indicatorSettings.smcSwingBullFilter,
            swingBearFilter: indicatorSettings.smcSwingBearFilter,
            showSwingPoints: false,
            swingLength: indicatorSettings.smcSwingLength,
            showStrongWeakHL: indicatorSettings.smcShowStrongWeakHL,
            showInternalOB: indicatorSettings.smcShowInternalOB,
            internalOBCount: indicatorSettings.smcInternalOBCount,
            showSwingOB: indicatorSettings.smcShowSwingOB,
            swingOBCount: indicatorSettings.smcSwingOBCount,
            obFilter: indicatorSettings.smcOBFilter,
            obMitigation: indicatorSettings.smcOBMitigation,
            showEqualHL: indicatorSettings.smcShowEqualHL,
            equalHLLength: indicatorSettings.smcEqualHLLength,
            equalHLThreshold: indicatorSettings.smcEqualHLThreshold,
            showFVG: indicatorSettings.smcShowFVG,
            fvgAutoThreshold: indicatorSettings.smcFVGAutoThreshold,
            fvgExtendBars: indicatorSettings.smcFVGExtendBars,
            showPDZones: indicatorSettings.smcShowPDZones,
            smcL2Validation: indicatorSettings.smcL2Validation,
            smcCVDTrap: indicatorSettings.smcCVDTrap,
            smcMicroFVG: indicatorSettings.smcMicroFVG,
            smcSweepDetection: indicatorSettings.smcSweepDetection,
            smcShowSwingPatterns: indicatorSettings.smcShowSwingPatterns,
        };

        let isCancelled = false;
        let lastSig = '';
        const htfTarget = indicatorSettings.smcShowMtfPoi
            ? resolveSmcHtf(interval, indicatorSettings.smcMtfTimeframe)
            : null;
        const curSym = symbol.toUpperCase();
        const curEx = exchange;

        const computeWithOptionalHtf = () => {
            if (isCancelled) return;
            const candles = allCandlesRef.current;
            if (candles.length < 10) return;

            const { walls: liveWalls, cvdData: liveCvd, footprintData: liveFp, currentPrice: livePx } = smcDataRef.current;
            const liveGodMode = autoFiboLiveRef.current.godModeData;

            let mtfPoi: SmcMtfPoi | null = null;
            if (htfTarget) {
                const cacheKey = `${curEx}:${curSym}:${htfTarget}`;
                const cached = htfCandlesCacheRef.current[cacheKey];
                const isFresh = Boolean(cached && Date.now() - cached.lastFetch < 30000 && cached.candles.length >= 20);
                if (!isFresh && !smcHtfInFlightRef.current.has(cacheKey)) {
                    smcHtfInFlightRef.current.add(cacheKey);
                    marketDepthService.getOHLCV(curSym, curEx, htfTarget, 300)
                        .then((fetched) => {
                            if (
                                isCancelled ||
                                activeSymbolRef.current.toUpperCase() !== curSym ||
                                activeExchangeRef.current !== curEx
                            ) return;
                            if (Array.isArray(fetched) && fetched.length > 0) {
                                const formatted = sanitizeAndSortCandles(fetched);
                                htfCandlesCacheRef.current[cacheKey] = { candles: formatted, lastFetch: Date.now() };
                                lastSig = '';
                                computeWithOptionalHtf();
                            }
                        })
                        .catch(() => {})
                        .finally(() => {
                            smcHtfInFlightRef.current.delete(cacheKey);
                        });
                }
                if (cached && cached.candles.length >= 20) {
                    const reconciled = reconcileHtfCandlesWithLive(cached.candles, candles, htfTarget);
                    mtfPoi = computeMtfSmcPoi(
                        reconciled as any,
                        htfTarget,
                        smcSettings as any,
                        liveWalls as any,
                        liveGodMode?.magnet_zones || [],
                        livePx
                    );
                }
            }

            try {
                const result = calculateSMC(candles, smcSettings as any, liveWalls as any, liveCvd, liveFp as any, livePx);
                const proOverlay = buildSmcProOverlay({
                    candles,
                    base: result,
                    settings: smcSettings as any,
                    walls: liveWalls as any,
                    magnetZones: liveGodMode?.magnet_zones || [],
                    currentPrice: livePx,
                    mtfPoi,
                    showBreakers: indicatorSettings.smcShowBreakers !== false,
                    showOte: indicatorSettings.smcShowOte !== false,
                    showMtfPoi: Boolean(indicatorSettings.smcShowMtfPoi),
                });
                if (!isCancelled) {
                    setSmcData(result);
                    setSmcProData(proOverlay);
                }
            } catch (err) {
                console.warn('SMC calculation error:', err);
            }
        };

        const runCalc = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (candles.length < 10) return;
            const { walls: liveWalls, cvdData: liveCvd, footprintData: liveFp } = smcDataRef.current;
            const liveGodMode = autoFiboLiveRef.current.godModeData;
            const l2Sig = `${liveWalls.length}:${liveWalls.slice(0, 3).map(w => `${w.price}:${w.size || 0}`).join(',')}:${liveGodMode?.magnet_zones?.length || 0}`;
            const cvdSig = indicatorSettings.smcCVDTrap ? `${liveCvd.length}:${liveCvd[liveCvd.length - 1]?.value || 0}` : '0';
            const fpSig = (indicatorSettings.smcMicroFVG || indicatorSettings.smcSweepDetection) ? `${liveFp.length}` : '0';
            const htfSig = htfTarget ? `${htfTarget}:${htfCandlesCacheRef.current[`${curEx}:${curSym}:${htfTarget}`]?.candles?.length || 0}` : '0';
            const sig = `${candlesVersionRef.current}|${l2Sig}|${cvdSig}|${fpSig}|${htfSig}`;
            if (sig === lastSig) return;
            lastSig = sig;
            computeWithOptionalHtf();
        };

        // Run immediately when settings toggle or candles become ready, then refresh on staggered interval
        runCalc();
        const cleanup = startStaggeredInterval(
            runCalc,
            Math.round((isThermalGuard ? 6000 : 4000) * thermalIntervalScale),
            staggerDelayMs
        );

        return () => {
            isCancelled = true;
            cleanup();
        };
    }, [
        indicatorSettings.showSMC,
        indicatorSettings.smcMode,
        indicatorSettings.smcStyle,
        indicatorSettings.smcShowInternals,
        indicatorSettings.smcInternalBullFilter,
        indicatorSettings.smcInternalBearFilter,
        indicatorSettings.smcConfluenceFilter,
        indicatorSettings.smcShowSwing,
        indicatorSettings.smcSwingBullFilter,
        indicatorSettings.smcSwingBearFilter,
        indicatorSettings.smcSwingLength,
        indicatorSettings.smcShowStrongWeakHL,
        indicatorSettings.smcShowInternalOB,
        indicatorSettings.smcInternalOBCount,
        indicatorSettings.smcShowSwingOB,
        indicatorSettings.smcSwingOBCount,
        indicatorSettings.smcOBFilter,
        indicatorSettings.smcOBMitigation,
        indicatorSettings.smcShowEqualHL,
        indicatorSettings.smcEqualHLLength,
        indicatorSettings.smcEqualHLThreshold,
        indicatorSettings.smcShowFVG,
        indicatorSettings.smcFVGAutoThreshold,
        indicatorSettings.smcFVGExtendBars,
        indicatorSettings.smcShowPDZones,
        indicatorSettings.smcL2Validation,
        indicatorSettings.smcCVDTrap,
        indicatorSettings.smcMicroFVG,
        indicatorSettings.smcSweepDetection,
        indicatorSettings.smcShowSwingPatterns,
        indicatorSettings.smcShowBreakers,
        indicatorSettings.smcShowOte,
        indicatorSettings.smcShowMtfPoi,
        indicatorSettings.smcMtfTimeframe,
        candlesReadyTick,
        symbol,
        interval,
        exchange,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);

    // ICT Killzones Calculation Effect (Throttled)
    useEffect(() => {
        if (!indicatorSettings.showICTKillzones) {
            setIctData(null);
            return;
        }

        const ictConfigs = {
            sessions: [
                { id: 'asia', name: 'Asia', session: indicatorSettings.ictAsiaSession, color: '#3b82f6', enabled: true },
                { id: 'london', name: 'London', session: indicatorSettings.ictLondonSession, color: '#ef4444', enabled: true },
                { id: 'nyam', name: 'NY AM', session: indicatorSettings.ictNyAmSession, color: '#089981', enabled: true },
                { id: 'nylu', name: 'NY Lunch', session: indicatorSettings.ictNyLunchSession, color: '#f59e0b', enabled: true },
                { id: 'nypm', name: 'NY PM', session: indicatorSettings.ictNyPmSession, color: '#a855f7', enabled: true },
            ],
            openingPrices: [
                { id: 'h1', label: 'Midnight', session: '0000-0001', color: '#ffffff', enabled: indicatorSettings.ictShowMidnightOpen },
                { id: 'h2', label: '06:00', session: '0600-0601', color: '#94a3b8', enabled: true },
                { id: 'h3', label: '10:00', session: '1000-1001', color: '#94a3b8', enabled: true },
                { id: 'h4', label: '14:00', session: '1400-1401', color: '#94a3b8', enabled: true },
            ],
            timestamps: [
                { id: 'v1', session: '0000-0001', color: '#334155', enabled: true },
                { id: 'v2', session: '0830-0831', color: '#334155', enabled: true },
                { id: 'v3', session: '1000-1001', color: '#334155', enabled: true },
                { id: 'v4', session: '1200-1201', color: '#334155', enabled: true },
            ],
            showPivots: indicatorSettings.ictShowPivots,
            showDWM: indicatorSettings.ictShowDWM,
            showOpeningPrices: indicatorSettings.ictShowOpeningPrices,
            showTimestamps: indicatorSettings.ictShowTimestamps,
            pivotsExtend: indicatorSettings.ictPivotsExtend,
            showSilverBullet: indicatorSettings.ictShowSilverBullet,
            showConfluence: indicatorSettings.ictShowConfluence,
            showAMD: indicatorSettings.ictShowAMD,
            showGaps: indicatorSettings.ictShowGaps,
            showVolatility: indicatorSettings.ictShowVolatility,
            showEquilibrium: indicatorSettings.ictShowEquilibrium,
        };

        let lastVersion = -1;
        const runIctCalc = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (candles.length < 10) return;
            if (lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;
            try {
                const result = calculateICTSuite(candles, ictConfigs);
                setIctData(result);
            } catch (err) {
                console.warn('ICT calculation error:', err);
            }
        };

        return startStaggeredInterval(
            runIctCalc,
            Math.round((isThermalGuard ? 6000 : 4000) * thermalIntervalScale),
            staggerDelayMs
        );
    }, [
        indicatorSettings.showICTKillzones,
        indicatorSettings.ictAsiaSession,
        indicatorSettings.ictLondonSession,
        indicatorSettings.ictNyAmSession,
        indicatorSettings.ictNyLunchSession,
        indicatorSettings.ictNyPmSession,
        indicatorSettings.ictShowMidnightOpen,
        indicatorSettings.ictShowPivots,
        indicatorSettings.ictShowDWM,
        indicatorSettings.ictShowOpeningPrices,
        indicatorSettings.ictShowTimestamps,
        indicatorSettings.ictPivotsExtend,
        indicatorSettings.ictShowSilverBullet,
        indicatorSettings.ictShowConfluence,
        indicatorSettings.ictShowAMD,
        indicatorSettings.ictShowGaps,
        indicatorSettings.ictShowVolatility,
        indicatorSettings.ictShowEquilibrium,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);

    // LuxAlgo ICT Concepts Engine
    useEffect(() => {
        if (!indicatorSettings.luxShowIndicator) {
            setLuxIctData(null);
            return;
        }

        const luxConfigs = {
            mode: indicatorSettings.luxMode,
            showMS: indicatorSettings.luxShowMS,
            swingLength: indicatorSettings.luxSwingLength,
            showMSS: indicatorSettings.luxShowMSS,
            showBOS: indicatorSettings.luxShowBOS,
            showDisplacement: indicatorSettings.luxShowDisplacement,
            percBody: indicatorSettings.luxPercBody,
            showVIMB: indicatorSettings.luxShowVIMB,
            vimbThreshold: indicatorSettings.luxVIMBThreshold,
            showOB: indicatorSettings.luxShowOB,
            obLookback: indicatorSettings.luxOBLookback,
            showBullOB: indicatorSettings.luxShowBullOB,
            showBearOB: indicatorSettings.luxShowBearOB,
            showOBLabels: indicatorSettings.luxShowOBLabels,
            showLiq: indicatorSettings.luxShowLiq,
            liqMargin: indicatorSettings.luxLiqMargin,
            liqVisibleCount: indicatorSettings.luxLiqVisibleCount,
            showFVG: indicatorSettings.luxShowFVG,
            bpr: indicatorSettings.luxBPR,
            fvgType: indicatorSettings.luxFVGType,
            fvgVisibleCount: indicatorSettings.luxFVGVisibleCount,
            showNWOG: indicatorSettings.luxShowNWOG,
            nwogMax: indicatorSettings.luxNWOGMax,
            showNDOG: indicatorSettings.luxShowNDOG,
            ndogMax: indicatorSettings.luxNDOGMax,
            fibMode: indicatorSettings.luxFibMode,
            fibExtend: indicatorSettings.luxFibExtend,
            showKillzones: indicatorSettings.luxShowKillzones,
        };

        const runLux = () => {
            const candles = allCandlesRef.current;
            if (candles.length < 10) return;
            try {
                // @ts-ignore
                const result = calculateLuxIctConcepts(candles, luxConfigs);
                setLuxIctData(result);
            } catch (err) {
                console.warn('LuxAlgo ICT calculation error:', err);
            }
        };

        const timer = setTimeout(runLux, 400);
        return () => clearTimeout(timer);
    }, [
        indicatorSettings.luxShowIndicator,
        indicatorSettings.luxMode,
        indicatorSettings.luxShowMS,
        indicatorSettings.luxSwingLength,
        indicatorSettings.luxShowMSS,
        indicatorSettings.luxShowBOS,
        indicatorSettings.luxShowDisplacement,
        indicatorSettings.luxPercBody,
        indicatorSettings.luxShowVIMB,
        indicatorSettings.luxVIMBThreshold,
        indicatorSettings.luxShowOB,
        indicatorSettings.luxOBLookback,
        indicatorSettings.luxShowBullOB,
        indicatorSettings.luxShowBearOB,
        indicatorSettings.luxShowOBLabels,
        indicatorSettings.luxShowLiq,
        indicatorSettings.luxLiqMargin,
        indicatorSettings.luxLiqVisibleCount,
        indicatorSettings.luxShowFVG,
        indicatorSettings.luxBPR,
        indicatorSettings.luxFVGType,
        indicatorSettings.luxFVGVisibleCount,
        indicatorSettings.luxShowNWOG,
        indicatorSettings.luxNWOGMax,
        indicatorSettings.luxShowNDOG,
        indicatorSettings.luxNDOGMax,
        indicatorSettings.luxFibMode,
        indicatorSettings.luxFibExtend,
        indicatorSettings.luxShowKillzones,
        candlesReadyTick
    ]);

    // Fetch ICT PO3 Data from Backend API
    useEffect(() => {
        if (!symbol || !indicatorSettings.showICTPO3) return;
        const fetchPO3 = async () => {
            if (document.hidden) return;
            try {
                const formattedSymbol = symbol.replace('/', '-');
                // Adjust base URL as needed for your env. Assuming proxy or relative route is working.
                const response = await fetch(`/api/v1/indicators/po3/${formattedSymbol}?timeframe=${interval}`);
                const resData = await response.json();
                if (resData.status === 'success') {
                    setIctPO3Data(resData.data);
                }
            } catch (err) {
                console.warn('Error fetching PO3 data:', err);
            }
        };
        fetchPO3();
        const intervalId = setInterval(fetchPO3, 60000); // refresh every minute
        return () => clearInterval(intervalId);
    }, [symbol, interval, indicatorSettings.showICTPO3]);

    // Supertrend Calculation Effect (Throttled)
    useEffect(() => {
        if (!indicatorSettings.showSupertrend) {
            setSupertrendData([]);
            return;
        }

        let lastVersion = -1;
        const runSupertrendCalc = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (candles.length < 10) return;
            if (lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;
            try {
                const result = calculateSupertrend(
                    candles,
                    indicatorSettings.supertrendAtrPeriod,
                    indicatorSettings.supertrendMultiplier,
                    indicatorSettings.supertrendChangeATR
                );
                setSupertrendData(result);
            } catch (err) {
                console.warn('Supertrend calculation error:', err);
            }
        };

        return startStaggeredInterval(
            runSupertrendCalc,
            Math.round((isThermalGuard ? 7500 : 5000) * thermalIntervalScale),
            staggerDelayMs
        );
    }, [
        indicatorSettings.showSupertrend,
        indicatorSettings.supertrendAtrPeriod,
        indicatorSettings.supertrendMultiplier,
        indicatorSettings.supertrendChangeATR,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);

    // MSB-OB Calculation Effect (Throttled)
    useEffect(() => {
        if (!indicatorSettings.showMsbOb) {
            setMsbObData(null);
            return;
        }

        let isCancelled = false;
        let lastVersion = -1;
        const runMsbObCalc = () => {
            if (document.hidden || isCancelled) return;
            const candles = allCandlesRef.current;
            if (!candles || candles.length < 10) return;
            if (lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;
            try {
                const result = calculateMsbOb(
                    candles,
                    indicatorSettings.msbObZigzagLen,
                    indicatorSettings.msbObFibFactor,
                    indicatorSettings.msbObDeleteBroken
                );
                if (!isCancelled) {
                    setMsbObData(result);
                }
            } catch (err) {
                console.warn('MSB-OB calculation error:', err);
            }
        };

        const cleanup = startStaggeredInterval(
            runMsbObCalc,
            Math.round((isThermalGuard ? 6000 : 4000) * thermalIntervalScale),
            staggerDelayMs
        );

        return () => {
            isCancelled = true;
            cleanup();
        };
    }, [
        indicatorSettings.showMsbOb,
        indicatorSettings.msbObZigzagLen,
        indicatorSettings.msbObFibFactor,
        indicatorSettings.msbObDeleteBroken,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);

    const quantumVpvrPoc = useMemo(() => {
        if (!vpvrData || vpvrData.length === 0) return 0;
        return vpvrData.reduce((max, row) => (row.volume > max.volume ? row : max), vpvrData[0]).price || 0;
    }, [vpvrData]);

    // ── Quantum AI v8 Calculation Effect ──
    useEffect(() => {
        if (!indicatorSettings.showQuantumAI) {
            setQuantumAiData([]);
            return;
        }

        let lastVersion = -1;
        let lastPoc = -1;
        const runQuantumCalc = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (!candles || candles.length < 100) return;
            if (lastVersion === candlesVersionRef.current && lastPoc === quantumVpvrPoc) return;
            lastVersion = candlesVersionRef.current;
            lastPoc = quantumVpvrPoc;
            try {
                const results = calculateQuantumAi(candles, {
                    showQuantumAI: indicatorSettings.showQuantumAI,
                    quantumMinConf: indicatorSettings.quantumMinConf,
                    quantumVolatilityFilter: indicatorSettings.quantumVolatilityFilter,
                    quantumVolThreshold: indicatorSettings.quantumVolThreshold,
                }, quantumVpvrPoc);
                setQuantumAiData(results);
            } catch (err) {
                console.warn('Quantum AI calculation error:', err);
            }
        };

        return startStaggeredInterval(
            runQuantumCalc,
            Math.round((isThermalGuard ? 7500 : 5000) * thermalIntervalScale),
            staggerDelayMs
        );
    }, [
        indicatorSettings.showQuantumAI,
        indicatorSettings.quantumMinConf,
        indicatorSettings.quantumVolatilityFilter,
        indicatorSettings.quantumVolThreshold,
        quantumVpvrPoc,
        symbol,
        interval,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);

    // ── VWAP Standard Deviation Bands Effect ──
    useEffect(() => {
        if (!indicatorSettings.showVWAPSD) {
            setVwapSDData([]);
            return;
        }

        let lastVersion = -1;
        const runVwapSDCalc = () => {
            if (document.hidden) return;
            const candles = allCandlesRef.current;
            if (!candles || candles.length < 5) return;
            if (lastVersion === candlesVersionRef.current) return;
            lastVersion = candlesVersionRef.current;
            try {
                const results = calculateVWAPSD(
                    candles,
                    indicatorSettings.vwapAnchor,
                    indicatorSettings.timezoneOffset || 0,
                    indicatorSettings.vwapSDMultiplier1,
                    indicatorSettings.vwapSDMultiplier2,
                    indicatorSettings.vwapSDMultiplier3
                );
                setVwapSDData(results);
            } catch (err) {
                console.warn('[VWAP SD] calculation error:', err);
            }
        };

        return startStaggeredInterval(
            runVwapSDCalc,
            Math.round((isThermalGuard ? 7500 : 5000) * thermalIntervalScale),
            staggerDelayMs
        );
    }, [
        indicatorSettings.showVWAPSD,
        indicatorSettings.vwapAnchor,
        indicatorSettings.timezoneOffset,
        indicatorSettings.vwapSDMultiplier1,
        indicatorSettings.vwapSDMultiplier2,
        indicatorSettings.vwapSDMultiplier3,
        symbol,
        interval,
        isThermalGuard,
        thermalIntervalScale,
        staggerDelayMs
    ]);
}
