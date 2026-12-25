import React, { useEffect, useState, useRef, useCallback } from 'react';
import { fetchApiKeys } from '@/services/settings';
import { botService } from '@/services/botService';
import { marketDataService } from '@/services/marketData';
import { marketDepthService } from '@/services/marketDepthService';
import { portfolioService } from '@/services/portfolioService';
import { calculateATR } from '@/utils/indicators';
import { mlModelsService } from '@/services/mlModelsService';
import type { CustomMLModel } from '@/types';
import { applyWallHunterPreset, type WallHunterPreset, type WallHunterPresetId } from '../wallHunterPresets';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useLatencyGuard } from '@/context/LatencyGuardContext';
import { useSettings } from '@/context/SettingsContext';
import { beginFloatingModalDrag, endFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { useBotStore } from '@/store/botStore';
import { getDefaultProxySymbol, toSafeNumber, toSafeInt } from './wallHunterHelpers';

export interface UseWallHunterModalParams {
    isOpen: boolean;
    onClose: () => void;
    symbol: string;
    exchange: string;
    bids: any[];
    asks: any[];
    onDeploySuccess?: (botId: number) => void;
}

export function useWallHunterModal({
    isOpen,
    onClose,
    symbol,
    exchange,
    bids,
    asks,
    onDeploySuccess,
}: UseWallHunterModalParams) {
    const { isThermalGuardActive } = useDeviceProfile();
    const { confirmIfHighLatency } = useLatencyGuard();
    const { userProfile } = useSettings();
    const isProUser = Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );
    const [savedKeys, setSavedKeys] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [activeTab, setActiveTab] = useState('basic');
    const [uiMode, setUiMode] = useState<'basic' | 'pro'>(() => {
        if (typeof window === 'undefined') return 'basic';
        try {
            const saved = localStorage.getItem('cosmo_wallhunter_ui_mode');
            if (saved === 'basic' || saved === 'pro') return saved;
        } catch {}
        return 'basic';
    });
    const [activePresetId, setActivePresetId] = useState<WallHunterPresetId | null>(null);
    const [useNativeTokenFee, setUseNativeTokenFee] = useState(false);
    const [liveFeeRate, setLiveFeeRate] = useState<number | null>(null);
    const [mlModels, setMlModels] = useState<CustomMLModel[]>([]);

    // --- Floating Modal Drag Position State (Zero-React-Re-render Direct GPU Transform Pattern, matching ManualTradeModal) ---
    const [modalPos, setModalPos] = useState<{ x: number; y: number }>(() => {
        const winW = typeof window !== 'undefined' ? (window.visualViewport?.width || window.innerWidth) : 1920;
        const winH = typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 1080;
        const isTabletOrSmall = winH < 920 || winW < 1200;
        const modalTargetW = Math.min(620, winW - 12);

        if (typeof window !== 'undefined') {
            try {
                const saved = localStorage.getItem('cosmo_wallhunter_modal_pos_v2');
                if (saved) {
                    const parsed = JSON.parse(saved);
                    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
                        // On tablets/smaller viewports (e.g. Redmi Pad Chrome), keep top offset compact so compact modal + margin fit cleanly
                        if (isTabletOrSmall) {
                            return {
                                x: Math.max(6, Math.min(parsed.x, winW - modalTargetW - 6)),
                                y: Math.max(8, Math.min(parsed.y, Math.max(12, winH - 734)))
                            };
                        }
                        return {
                            x: Math.max(6, Math.min(parsed.x, winW - modalTargetW - 6)),
                            y: Math.max(6, Math.min(parsed.y, winH - 250))
                        };
                    }
                }
            } catch {}
        }

        return {
            x: isTabletOrSmall
                ? Math.max(6, Math.round((winW - modalTargetW) / 2))
                : Math.max(20, Math.min(winW - 635, Math.round(winW * 0.34))),
            y: isTabletOrSmall
                ? Math.max(10, Math.round((winH - Math.min(720, winH - 24)) * 0.25))
                : Math.max(20, Math.min(Math.round(winH * 0.1), Math.max(20, winH - 790)))
        };
    });

    const hasUserDraggedModalRef = useRef<boolean>(
        typeof window !== 'undefined' ? Boolean(localStorage.getItem('cosmo_wallhunter_modal_pos_v2')) : false
    );

    const dragRef = useRef({
        isDragging: false,
        startX: 0,
        startY: 0,
        originX: 0,
        originY: 0,
        currentX: 0,
        currentY: 0,
        minX: 6,
        maxX: 1500,
        minY: 10,
        maxY: 1000
    });
    const modalContainerRef = useRef<HTMLDivElement>(null);
    const activeDragCleanupRef = useRef<(() => void) | null>(null);

    // --- NEW: Trading Mode State ---
    const [tradingMode, setTradingMode] = useState<'spot' | 'futures'>('spot');
    const [strategyMode, setStrategyMode] = useState<'long' | 'short' | 'auto'>('long');
    const [availableExchanges, setAvailableExchanges] = useState<string[]>([]);
    const [isMinimized, setIsMinimized] = useState(false);
    const hasLoadedBotRef = useRef(false);

    const [form, setForm] = useState({
        botName: '',
        selectedStrategy: 'wall_hunter',
        breakPercentage: 0.5,
        cascadingTpMode: 'dynamic',
        bandTolerance: 0.1,
        symbol: symbol,
        exchange: exchange,
        isPaper: true,
        apiKeyId: '',
        vol: 500000,
        spread: 0.0002,
        useNativeOtoco: false,
        enableRiskSl: false,
        risk: 0.5,
        enableTsl: false,
        tsl: 0.03,
        tslActivationPct: 0.13,
        amount: 100,
        amount_base: '',
        sellOrderType: 'limit',
        spoofTime: 3.0,
        enablePartialTp: false,
        partialTp: 20.0,
        partialTpTriggerPct: 0.26,
        enableBreakevenSl: false,
        breakevenTriggerPct: 0.1,
        breakevenTargetPct: 0.02,
        vpvrEnabled: false,
        vpvrTolerance: 0.2,
        atrEnabled: false,
        atrPeriod: 14,
        atrMultiplier: 2.0,
        enableZeroTolerance: false,
        zeroToleranceTicks: 0,

        // --- NEW: Custom Buy Order Type & Buffer ---
        buyOrderType: 'limit',
        limitBuffer: 0.05,
        entryOrderTimeout: 30.0,

        // --- NEW: Risk SL Order Type ---
        slOrderType: 'smart_chase',
        smartChaseDeviationPct: 1.0,
        smartChaseDelayMs: 1500,
        smartChaseMaxAttempts: 15,

        enableWallTrigger: false,
        maxWallDistancePct: 1.0,
        enableLiqTrigger: false,
        liqThreshold: 50000,
        liqTargetSide: 'auto',
        enableMicroScalp: false,
        microScalpProfitTicks: 2,
        microScalpMinWall: 100000,

        tradingSessions: ['None'],

        enableLiqCascade: false,
        liqCascadeWindow: 5,
        enableDynamicLiq: false,
        dynamicLiqMultiplier: 1.0,
        enableObImbalance: false,
        obImbalanceRatio: 1.5,

        // --- NEW: WallHunter Smart L2 Filters ---
        enableOibFilter: false,
        minOibThreshold: 0.65,
        enableDynamicAtrScalp: false,
        microScalpAtrMultiplier: 0.5,

        followBtcLiq: false,
        btcLiqThreshold: 500000,

        // --- NEW: Futures Specific States ---
        marginMode: 'isolated',
        leverage: 10,
        positionDirection: 'auto',
        reduceOnly: true,
        liquidationSafetyPct: 5.0,

        // --- NEW: CVD Absorption Confirmation ---
        enableAbsorption: false,
        absorptionThreshold: 50000,
        absorptionWindow: 10,

        // --- NEW: Iceberg & Hidden Wall Trigger ---
        enableIcebergTrigger: false,
        icebergTimeWindowSecs: 10,
        icebergMinAbsorbedVol: 100000,

        // --- NEW: God Mode ML Trigger ---
        enableGodModeEntryTrigger: false,
        godModeLongThreshold: 80,
        godModeShortThreshold: -80,

        // --- NEW: BTC Correlation Filter ---
        enableBtcCorrelation: false,
        btcCorrelationThreshold: 0.7,
        btcTimeWindow: 15,
        btcMinMovePct: 0.1,

        // --- NEW: Adaptive Trend Filter ---
        enableTrendFilter: false,
        trendFilterMode: 'auto' as 'auto' | 'fixed',
        trendFilterLookback: 200,
        trendFilterThreshold: 'Strong',
        trendFilterDev: 2.0,
        enableTrendVolume: false,
        trendVolumeMultiplier: 1.5,

        // --- NEW: Dual Engine Command Center ---
        enableDualEngine: false,
        dualEngineMode: 'Classic',
        dualEngineConfluenceMode: false,
        dualEngineMinConfluence: 3,
        dualEngineEmaFilter: false,
        dualEngineTripleEmaFilter: false,
        dualEngineRsiFilter: false,
        dualEngineCandleFilter: false,
        dualEngineEmaLength: 100,
        dualEngineEmaFast: 10,
        dualEngineEmaMed: 15,
        dualEngineEmaSlow: 27,
        dualEngineRsiLength: 14,
        dualEngineRsiOb: 70,
        dualEngineRsiOs: 30,
        dualEngineMacdFilter: false,
        dualEngineMacdFast: 12,
        dualEngineMacdSlow: 26,
        dualEngineMacdSignal: 9,
        dualEngineSqueezeFilter: false,
        dualEngineSqueezeLength: 20,
        dualEngineSqueezeBbMult: 2.0,
        dualEngineSqueezeKcMult: 1.5,
        dualEngineAdxFilter: false,
        dualEngineAdxLength: 14,
        dualEngineAdxThreshold: 25,
        dualEngineVolFilter: false,
        dualEngineVolLength: 20,
        dualEngineVolMultiplier: 1.5,
        dualEngineTimeframe: '1m',

        // --- NEW: Modular UT Bot Alerts ---
        enableUtBot: false,
        enableUtTrendFilter: false,
        enableUtEntryTrigger: false,
        enableUtTrendUnlockMode: false,
        enableUtTrailingSl: false,
        utBotSensitivity: 1.0,
        utBotAtrPeriod: 10,
        utBotUseHeikinAshi: false,
        utBotTimeframe: '15m',

        utBotCandleClose: false,
        utBotValidationSecs: 0,
        utBotRetestSnipe: false,

        // --- NEW: Modular Supertrend ---
        enableSupertrendBot: false,
        enableSupertrendTrendFilter: false,
        enableSupertrendEntryTrigger: false,
        enableSupertrendTrendUnlockMode: false,
        enableSupertrendTrailingSl: false,
        enableSupertrendExit: false,
        supertrendExitTimeout: 5,
        supertrendPeriod: 10,
        supertrendMultiplier: 3.0,
        supertrendTimeframe: '15m',
        supertrendCandleClose: false,

        // --- NEW: Proxy Orderbook Routing ---
        enableProxyWall: false,
        proxyExchange: 'binance',
        proxySymbol: '',

        // --- NEW: Smart Wick S/R ---
        enableWickSr: false,
        wickSrModes: ['bounce'],
        wickSrTimeframe: '15m',
        wickSrSweepThreshold: 3,
        wickSrLookback: 300,
        wickSrMinTouches: 3,
        wickSrAtrPeriod: 14,
        wickSrAtrMultiplier: 0.5,
        enableWickSrOib: false,
        enableDynamicWickTp: false,
        dynamicTpFrontrunPct: 0.0,

        // --- NEW: Auto Trading Zone & Breakout/Breakdown Strategy ---
        enableTradingZone: false,
        tradingZoneTimeframe: '15m',
        tradingZoneLookback: 80 as number | '',
        tradingZoneSensitivity: 'balanced' as 'tight' | 'balanced' | 'wide',
        tradingZoneAtrMultiplier: 0.45 as number | '',
        tradingZoneMinConfidence: 62 as number | '',
        tradingZoneEnableFakeout: true,
        tradingZoneConfirmOnClose: true,
        tradingZoneUseLiveForce: true,
        tradingZoneEarlyIgnition: false,
        tradingZoneUseSlClusters: true,
        tradingZoneAntiStopHuntSl: true,
        tradingZoneFootprintConfirm: true,
        tradingZoneSpikeVeto: true,
        tradingZoneSpikeVetoThreshold: 72 as number | '',

        // --- NEW: Auto Fibo TP ---
        enableAutoFiboTp: true,
        autoFiboTargetLevel: 0.236,
        autoFiboTimeframe: '15m',
        autoFiboLookback: 50,

        // --- NEW: VWAP SD Snipe ---
        enableVWAPSDSnipe: false,
        vwapSDAnchor: 'Daily',
        vwapSDMultiplier: 3.0,
        vwapSDMinWall: 500000,

        // --- Auto-Stop Limits ---
        enableBreakevenStop: false,
        breakevenType: 'pct',
        breakevenActivationPct: 1.0,
        breakevenFeeBufferPct: 0.2,
        enableTrailingBreakeven: false,
        trailingBreakevenMode: 'auto',
        trailingBreakevenType: 'pct',
        trailingBreakevenDistance: 0.0,
        enableBreakevenCooldown: false,
        breakevenCooldownMins: 15,

        enableGlobalTp: false,
        globalTpTarget: 0.0,
        globalTpType: 'daily',
        globalTpCloseMode: 'hard',
        globalTpAction: 'stop_bot',
        enableTrailingGlobalTp: false,
        trailingGlobalTpMode: 'auto',
        trailingGlobalTpType: 'pct',
        trailingGlobalTpDistance: 0.0,

        // --- L2 ML Filter ---
        enableMlFilter: false,
        mlExecutionMode: 'basic',
        mlModelId: '',
        mlBullishThreshold: 0.5,
        mlBearishThreshold: 0.5,

        enableTaSnapshot: true,
        taSnapshotTimeframe: '15m'
    });

    const [existingBot, setExistingBot] = useState<any>(null);
    const [lastInitializedSymbol, setLastInitializedSymbol] = useState('');
    // 'update' = update the existing bot | 'new' = deploy a brand new bot regardless
    const [deployMode, setDeployMode] = useState<'update' | 'new'>('update');

    const effectiveProxySymbol = form.proxySymbol || getDefaultProxySymbol(form.symbol);
    const cleanQuoteAsset = (form.symbol ? (form.symbol.split('/')[1] || 'USDT').split(':')[0] : 'USDT') || 'USDT';

    useEffect(() => {
        setForm(prev => ({
            ...prev,
            symbol,
            exchange,
            proxySymbol: (!prev.enableProxyWall || !prev.proxySymbol || prev.proxySymbol === getDefaultProxySymbol(prev.symbol))
                ? (prev.enableProxyWall ? getDefaultProxySymbol(symbol) : '')
                : prev.proxySymbol,
        }));
    }, [symbol, exchange]);

    // Smart default calculation on first load
    const topBidPrice = bids.length > 0 ? Number(bids[0].price) : 0;
    const topAskPrice = asks.length > 0 ? Number(asks[0].price) : 0;
    useEffect(() => {
        if (isOpen && symbol !== lastInitializedSymbol && (topBidPrice > 0 || topAskPrice > 0) && !existingBot) {
            const initialPrice = topBidPrice > 0 ? topBidPrice : topAskPrice;
            let dynamicStep = 0.01;
            let displayDigits = 2;
            if (initialPrice < 0.000000001) { dynamicStep = 0.00000000001; displayDigits = 11; }
            else if (initialPrice < 0.00000001) { dynamicStep = 0.0000000001; displayDigits = 10; }
            else if (initialPrice < 0.0000001) { dynamicStep = 0.000000001; displayDigits = 9; }
            else if (initialPrice < 0.000001) { dynamicStep = 0.00000001; displayDigits = 8; }
            else if (initialPrice < 0.00001) { dynamicStep = 0.0000001; displayDigits = 7; }
            else if (initialPrice < 0.0001) { dynamicStep = 0.000001; displayDigits = 6; }
            else if (initialPrice < 0.001) { dynamicStep = 0.00001; displayDigits = 5; }
            else if (initialPrice < 1) { dynamicStep = 0.0001; displayDigits = 4; }
            else if (initialPrice < 10) { dynamicStep = 0.001; displayDigits = 3; }
            else if (initialPrice < 100) { dynamicStep = 0.01; displayDigits = 2; }
            else if (initialPrice < 1000) { dynamicStep = 0.1; displayDigits = 1; }

            // Set default ~0.1% or minimum 2 steps
            const idealSpread = Math.max(dynamicStep * 2, initialPrice * 0.001);
            const defaultSpread = parseFloat(idealSpread.toFixed(displayDigits));

            setForm(prev => ({ ...prev, spread: defaultSpread }));
            setLastInitializedSymbol(symbol);
        }
    }, [isOpen, symbol, topBidPrice, topAskPrice, existingBot, lastInitializedSymbol]);

    useEffect(() => {
        if (form.exchange !== 'binance' && form.exchange !== 'mexc' && form.exchange !== 'kucoin') {
            setUseNativeTokenFee(false);
        }
    }, [form.exchange]);

    useEffect(() => {
        if (isOpen) {
            try {
                if (typeof fetchApiKeys === 'function') {
                    fetchApiKeys().then((keys: any) => setSavedKeys(keys || [])).catch(() => { });
                }

                mlModelsService.getModels().then(models => {
                    setMlModels(models || []);
                }).catch(() => { });

                hasLoadedBotRef.current = false;
                botService.getAllBots().then((bots: any) => {
                    const activeWallHunter = bots.find((b: any) => b.market === symbol && b.strategy === 'wall_hunter' && b.status === 'active');
                    if (activeWallHunter) {
                        setExistingBot(activeWallHunter);
                        setDeployMode('update'); // Default to update mode when existing bot detected
                        const c = activeWallHunter.config || {};

                        // Detect mode from existing config
                        if (c.trading_mode === 'futures') {
                            setTradingMode('futures');
                        } else {
                            setTradingMode('spot');
                        }
                        if (c.strategy_mode === 'short') {
                            setStrategyMode('short');
                        } else {
                            setStrategyMode('long');
                        }

                        setForm(prev => ({
                            ...prev,
                            botName: activeWallHunter.name || '',
                            selectedStrategy: activeWallHunter.strategy || 'wall_hunter',
                            breakPercentage: c.break_percentage || 0.5,
                            cascadingTpMode: c.cascading_tp_mode || 'dynamic',
                            bandTolerance: c.band_tolerance || 0.1,
                            exchange: activeWallHunter.exchange,
                            isPaper: activeWallHunter.is_paper_trading,
                            apiKeyId: activeWallHunter.api_key_id || '',
                            vol: c.vol_threshold || 500000,
                            spread: c.target_spread || 0.0002,
                            useNativeOtoco: c.use_native_binance_otoco !== undefined ? c.use_native_binance_otoco : false,
                            enableRiskSl: c.risk_pct !== undefined ? c.risk_pct > 0 : false,
                            risk: c.risk_pct && c.risk_pct > 0 ? c.risk_pct : 0.5,
                            enableTsl: c.trailing_stop !== undefined ? c.trailing_stop > 0 : false,
                            tsl: c.trailing_stop !== undefined && c.trailing_stop > 0 ? c.trailing_stop : 0.03,
                            tslActivationPct: c.tsl_activation_pct !== undefined ? c.tsl_activation_pct : 0.13,
                            amount: activeWallHunter.amount_per_trade || 100,
                            amount_base: activeWallHunter.amount_base_per_trade || '',
                            sellOrderType: activeWallHunter.sell_order_type || 'limit',
                            slOrderType: c.sl_order_type || 'limit',
                            smartChaseDeviationPct: c.smart_chase_deviation_pct !== undefined ? c.smart_chase_deviation_pct : 1.0,
                            smartChaseDelayMs: c.smart_chase_delay_ms !== undefined ? c.smart_chase_delay_ms : 1500,
                            smartChaseMaxAttempts: c.smart_chase_max_attempts !== undefined ? c.smart_chase_max_attempts : 15,
                            spoofTime: c.min_wall_lifetime !== undefined ? c.min_wall_lifetime : 3.0,
                            enablePartialTp: c.partial_tp_pct !== undefined ? c.partial_tp_pct > 0 : false,
                            partialTp: c.partial_tp_pct !== undefined && c.partial_tp_pct > 0 ? c.partial_tp_pct : 20.0,
                            partialTpTriggerPct: c.partial_tp_trigger_pct || 0.26,
                            enableBreakevenSl: c.sl_breakeven_trigger_pct !== undefined ? c.sl_breakeven_trigger_pct > 0 : false,
                            breakevenTriggerPct: c.sl_breakeven_trigger_pct !== undefined && c.sl_breakeven_trigger_pct > 0 ? c.sl_breakeven_trigger_pct : 0.1,
                            breakevenTargetPct: c.sl_breakeven_target_pct !== undefined ? c.sl_breakeven_target_pct : 0.02,
                            enableZeroTolerance: c.enable_zero_tolerance !== undefined ? c.enable_zero_tolerance : false,
                            zeroToleranceTicks: c.zero_tolerance_ticks !== undefined ? c.zero_tolerance_ticks : 0,
                            vpvrEnabled: c.vpvr_enabled !== undefined ? c.vpvr_enabled : false,
                            vpvrTolerance: c.vpvr_tolerance !== undefined ? c.vpvr_tolerance : 0.2,
                            atrEnabled: c.atr_sl_enabled !== undefined ? c.atr_sl_enabled : false,
                            atrPeriod: c.atr_period !== undefined ? c.atr_period : 14,
                            atrMultiplier: c.atr_multiplier !== undefined ? c.atr_multiplier : 2.0,

                            enableWallTrigger: c.enable_wall_trigger !== undefined ? c.enable_wall_trigger : false,
                            maxWallDistancePct: c.max_wall_distance_pct !== undefined ? c.max_wall_distance_pct : 1.0,
                            enableLiqTrigger: c.enable_liq_trigger !== undefined ? c.enable_liq_trigger : false,
                            liqThreshold: c.liq_threshold || 50000,
                            liqTargetSide: c.liq_target_side || 'auto',
                            enableMicroScalp: c.enable_micro_scalp !== undefined ? c.enable_micro_scalp : false,
                            microScalpProfitTicks: c.micro_scalp_profit_ticks || 2,
                            microScalpMinWall: c.micro_scalp_min_wall || 100000,
                            tradingSessions: c.trading_sessions || [c.trading_session || 'None'],

                            enableLiqCascade: c.enable_liq_cascade !== undefined ? c.enable_liq_cascade : false,
                            liqCascadeWindow: c.liq_cascade_window || 5,
                            enableDynamicLiq: c.enable_dynamic_liq !== undefined ? c.enable_dynamic_liq : false,
                            dynamicLiqMultiplier: c.dynamic_liq_multiplier || 1.0,
                            enableObImbalance: c.enable_ob_imbalance !== undefined ? c.enable_ob_imbalance : false,
                            obImbalanceRatio: c.ob_imbalance_ratio || 1.5,

                            // Load WallHunter Smart L2 logic
                            enableOibFilter: c.enable_oib_filter !== undefined ? c.enable_oib_filter : false,
                            minOibThreshold: c.min_oib_threshold || 0.65,
                            enableDynamicAtrScalp: c.enable_dynamic_atr_scalp !== undefined ? c.enable_dynamic_atr_scalp : false,
                            microScalpAtrMultiplier: c.micro_scalp_atr_multiplier || 0.5,

                            followBtcLiq: c.follow_btc_liq !== undefined ? c.follow_btc_liq : false,
                            btcLiqThreshold: c.btc_liq_threshold || 500000,

                            dualEngineTimeframe: c.dual_engine_timeframe || '1m',

                            // Futures existing configs
                            marginMode: c.margin_mode || 'isolated',
                            leverage: c.leverage || 10,
                            positionDirection: c.position_direction || 'auto',
                            reduceOnly: c.reduce_only !== undefined ? c.reduce_only : true,
                            liquidationSafetyPct: c.liquidation_safety_pct || 5.0,

                            enableAbsorption: c.enable_absorption !== undefined ? c.enable_absorption : false,
                            absorptionThreshold: c.absorption_threshold || 50000,
                            absorptionWindow: c.absorption_window || 10,

                            enableIcebergTrigger: c.enable_iceberg_trigger !== undefined ? c.enable_iceberg_trigger : false,
                            icebergTimeWindowSecs: c.iceberg_time_window_secs || 10,
                            icebergMinAbsorbedVol: c.iceberg_min_absorbed_vol || 100000,

                            enableGodModeEntryTrigger: c.enable_god_mode_entry_trigger !== undefined ? c.enable_god_mode_entry_trigger : false,
                            godModeLongThreshold: c.god_mode_long_threshold || 80,
                            godModeShortThreshold: c.god_mode_short_threshold || -80,


                            enableBtcCorrelation: c.enable_btc_correlation !== undefined ? c.enable_btc_correlation : false,
                            btcCorrelationThreshold: c.btc_correlation_threshold || 0.7,
                            btcTimeWindow: c.btc_time_window || 15,
                            btcMinMovePct: c.btc_min_move_pct || 0.1,

                            enableTrendFilter: c.enable_trend_filter !== undefined ? c.enable_trend_filter : false,
                            trendFilterMode: (c.trend_filter_mode === 'auto' ? 'auto' : 'fixed') as 'auto' | 'fixed',
                            trendFilterLookback: c.trend_filter_lookback || 200,
                            trendFilterThreshold: c.trend_filter_threshold || 'Strong',
                            trendFilterDev: c.trend_filter_dev || 2.0,
                            enableTrendVolume: c.enable_trend_volume !== undefined ? c.enable_trend_volume : false,
                            trendVolumeMultiplier: c.trend_volume_multiplier || 1.5,

                            enableUtBot: !!(c.enable_ut_trend_filter || c.enable_ut_entry_trigger || c.enable_ut_trailing_sl),
                            enableUtTrendFilter: c.enable_ut_trend_filter !== undefined ? c.enable_ut_trend_filter : false,
                            enableUtEntryTrigger: c.enable_ut_entry_trigger !== undefined ? c.enable_ut_entry_trigger : false,
                            enableUtTrendUnlockMode: c.enable_ut_trend_unlock_mode !== undefined ? c.enable_ut_trend_unlock_mode : false,
                            enableUtTrailingSl: c.enable_ut_trailing_sl !== undefined ? c.enable_ut_trailing_sl : false,
                            utBotSensitivity: c.ut_bot_sensitivity || 1.0,
                            utBotAtrPeriod: c.ut_bot_atr_period || 10,
                            utBotUseHeikinAshi: c.ut_bot_use_heikin_ashi !== undefined ? c.ut_bot_use_heikin_ashi : false,
                            utBotTimeframe: c.ut_bot_timeframe || '15m',

                            utBotCandleClose: c.ut_bot_candle_close !== undefined ? c.ut_bot_candle_close : false,
                            utBotValidationSecs: c.ut_bot_validation_secs || 0,
                            utBotRetestSnipe: c.ut_bot_retest_snipe !== undefined ? c.ut_bot_retest_snipe : false,

                            // Load Modular Supertrend settings
                            enableSupertrendBot: !!(c.enable_supertrend_trend_filter || c.enable_supertrend_entry_trigger || c.enable_supertrend_trailing_sl || c.enable_supertrend_exit),
                            enableSupertrendTrendFilter: c.enable_supertrend_trend_filter !== undefined ? c.enable_supertrend_trend_filter : false,
                            enableSupertrendEntryTrigger: c.enable_supertrend_entry_trigger !== undefined ? c.enable_supertrend_entry_trigger : false,
                            enableSupertrendTrendUnlockMode: c.enable_supertrend_trend_unlock_mode !== undefined ? c.enable_supertrend_trend_unlock_mode : false,
                            enableSupertrendTrailingSl: c.enable_supertrend_trailing_sl !== undefined ? c.enable_supertrend_trailing_sl : false,
                            enableSupertrendExit: c.enable_supertrend_exit !== undefined ? c.enable_supertrend_exit : false,
                            supertrendExitTimeout: c.supertrend_exit_timeout || 5,
                            supertrendPeriod: c.supertrend_period || 10,
                            supertrendMultiplier: c.supertrend_multiplier || 3.0,
                            supertrendTimeframe: c.supertrend_timeframe || '15m',
                            supertrendCandleClose: c.supertrend_candle_close !== undefined ? c.supertrend_candle_close : false,

                            // Load custom buy order settings
                            buyOrderType: c.buy_order_type || 'limit',
                            limitBuffer: c.limit_buffer !== undefined ? c.limit_buffer : 0.05,
                            entryOrderTimeout: c.entry_order_timeout || 30.0,

                            // Proxy Wall Support
                            enableProxyWall: c.enable_proxy_wall !== undefined ? c.enable_proxy_wall : false,
                            proxyExchange: c.proxy_exchange || 'binance',
                            proxySymbol: c.proxy_symbol || (c.enable_proxy_wall ? getDefaultProxySymbol(symbol) : ''),

                            // Smart Wick SR
                            enableWickSr: c.enable_wick_sr !== undefined ? c.enable_wick_sr : false,
                            wickSrModes: c.wick_sr_modes || ['bounce'],
                            wickSrTimeframe: c.wick_sr_timeframe || '15m',
                            wickSrSweepThreshold: c.wick_sr_sweep_threshold || 3,
                            wickSrLookback: c.wick_sr_lookback || 300,
                            wickSrMinTouches: c.wick_sr_min_touches || 3,
                            wickSrAtrPeriod: c.wick_sr_atr_period || 14,
                            wickSrAtrMultiplier: c.wick_sr_atr_multiplier || 0.5,
                            enableWickSrOib: c.enable_wick_sr_oib !== undefined ? c.enable_wick_sr_oib : false,
                            enableDynamicWickTp: c.enable_dynamic_wick_tp !== undefined ? c.enable_dynamic_wick_tp : false,
                            dynamicTpFrontrunPct: c.dynamic_tp_frontrun_pct !== undefined ? c.dynamic_tp_frontrun_pct : 0.0,

                            // Auto Trading Zone & Breakout/Breakdown Strategy
                            enableTradingZone: c.enable_trading_zone !== undefined ? c.enable_trading_zone : false,
                            tradingZoneTimeframe: c.trading_zone_timeframe || '15m',
                            tradingZoneLookback: c.trading_zone_lookback || 80,
                            tradingZoneSensitivity: (['tight', 'balanced', 'wide'].includes(c.trading_zone_sensitivity) ? c.trading_zone_sensitivity : 'balanced') as 'tight' | 'balanced' | 'wide',
                            tradingZoneAtrMultiplier: c.trading_zone_atr_multiplier !== undefined ? c.trading_zone_atr_multiplier : 0.45,
                            tradingZoneMinConfidence: c.trading_zone_min_confidence !== undefined ? c.trading_zone_min_confidence : 62,
                            tradingZoneEnableFakeout: c.trading_zone_enable_fakeout !== undefined ? c.trading_zone_enable_fakeout : true,
                            tradingZoneConfirmOnClose: c.trading_zone_confirm_on_close !== undefined ? Boolean(c.trading_zone_confirm_on_close) : true,
                            tradingZoneUseLiveForce: c.trading_zone_use_live_force !== undefined ? Boolean(c.trading_zone_use_live_force) : true,
                            tradingZoneEarlyIgnition: c.trading_zone_early_ignition !== undefined ? Boolean(c.trading_zone_early_ignition) : false,
                            tradingZoneUseSlClusters: c.trading_zone_use_sl_clusters !== undefined ? Boolean(c.trading_zone_use_sl_clusters) : true,
                            tradingZoneAntiStopHuntSl: c.trading_zone_anti_stop_hunt_sl !== undefined ? Boolean(c.trading_zone_anti_stop_hunt_sl) : true,
                            tradingZoneFootprintConfirm: c.trading_zone_footprint_confirm !== undefined ? Boolean(c.trading_zone_footprint_confirm) : true,
                            tradingZoneSpikeVeto: c.trading_zone_spike_veto !== undefined ? Boolean(c.trading_zone_spike_veto) : true,
                            tradingZoneSpikeVetoThreshold: c.trading_zone_spike_veto_threshold !== undefined ? c.trading_zone_spike_veto_threshold : 72,

                            // Auto Fibo TP
                            enableAutoFiboTp: c.enable_auto_fibo_tp !== undefined ? c.enable_auto_fibo_tp : true,
                            autoFiboTargetLevel: c.auto_fibo_target_level !== undefined ? c.auto_fibo_target_level : 0.236,
                            autoFiboTimeframe: c.auto_fibo_timeframe || '15m',
                            autoFiboLookback: c.auto_fibo_lookback || 50,

                            enableVWAPSDSnipe: c.enable_vwap_sd_snipe !== undefined ? c.enable_vwap_sd_snipe : false,
                            vwapSDAnchor: c.vwap_sd_anchor || 'Daily',
                            vwapSDMultiplier: c.vwap_sd_multiplier || 3.0,
                            vwapSDMinWall: c.vwap_sd_min_wall || 500000,

                            // Load Advanced Risk Management
                            enableBreakevenStop: c.enable_breakeven_stop !== undefined ? c.enable_breakeven_stop : false,
                            breakevenType: c.breakeven_type || 'pct',
                            breakevenActivationPct: c.breakeven_activation_pct !== undefined ? c.breakeven_activation_pct : 1.0,
                            breakevenFeeBufferPct: c.breakeven_fee_buffer_pct !== undefined ? c.breakeven_fee_buffer_pct : 0.2,
                            enableTrailingBreakeven: c.enable_trailing_breakeven !== undefined ? c.enable_trailing_breakeven : false,
                            trailingBreakevenMode: c.trailing_breakeven_mode || 'auto',
                            trailingBreakevenType: c.trailing_breakeven_type || 'pct',
                            trailingBreakevenDistance: c.trailing_breakeven_distance !== undefined ? c.trailing_breakeven_distance : 0.0,
                            enableBreakevenCooldown: c.enable_breakeven_cooldown !== undefined ? c.enable_breakeven_cooldown : false,
                            breakevenCooldownMins: c.breakeven_cooldown_mins !== undefined ? c.breakeven_cooldown_mins : 15,

                            enableGlobalTp: c.enable_global_tp !== undefined ? c.enable_global_tp : false,
                            globalTpTarget: c.global_tp_target || 0.0,
                            globalTpType: c.global_tp_type || 'daily',
                            globalTpCloseMode: c.global_tp_close_mode || 'hard',
                            globalTpAction: c.global_tp_action || 'stop_bot',
                            enableTrailingGlobalTp: c.enable_trailing_global_tp !== undefined ? c.enable_trailing_global_tp : false,
                            trailingGlobalTpMode: c.trailing_global_tp_mode || 'auto',
                            trailingGlobalTpType: c.trailing_global_tp_type || 'pct',
                            trailingGlobalTpDistance: c.trailing_global_tp_distance !== undefined ? c.trailing_global_tp_distance : 0.0,

                            enableMlFilter: c.enable_ml_filter !== undefined ? c.enable_ml_filter : false,
                            mlExecutionMode: c.ml_execution_mode || 'basic',
                            mlModelId: c.ai_model_id || '',
                            mlBullishThreshold: c.ml_bullish_threshold !== undefined ? c.ml_bullish_threshold : 0.5,
                            mlBearishThreshold: c.ml_bearish_threshold !== undefined ? c.ml_bearish_threshold : 0.5,

                            enableTaSnapshot: c.enable_ta_snapshot !== undefined ? c.enable_ta_snapshot : true,
                            taSnapshotTimeframe: c.ta_snapshot_timeframe || '15m'
                        }));
                    } else {
                        setExistingBot(null);
                    }
                }).catch(() => { }).finally(() => {
                    const pendingSync = useBotStore.getState().pendingUtBotSync;
                    if (pendingSync && pendingSync.symbol === symbol && Date.now() - pendingSync.timestamp < 60000) {
                        const supportedTfs = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d'];
                        setForm(prev => ({
                            ...prev,
                            enableUtBot: true,
                            enableUtEntryTrigger: true,
                            utBotSensitivity: pendingSync.sensitivity,
                            utBotAtrPeriod: pendingSync.atrPeriod,
                            utBotUseHeikinAshi: pendingSync.useHeikinAshi,
                            utBotTimeframe: supportedTfs.includes(pendingSync.timeframe) ? pendingSync.timeframe : prev.utBotTimeframe,
                            utBotCandleClose: pendingSync.candleClose,
                            utBotRetestSnipe: pendingSync.retestSnipe,
                        }));
                        useBotStore.getState().setPendingUtBotSync(null);
                    }
                    const pendingTrendSync = useBotStore.getState().pendingTrendFinderSync;
                    if (pendingTrendSync && pendingTrendSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingTrendSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            enableTrendFilter: true,
                            trendFilterMode: pendingTrendSync.mode,
                            trendFilterLookback: pendingTrendSync.lookback,
                            trendFilterThreshold: pendingTrendSync.threshold,
                            trendFilterDev: pendingTrendSync.dev,
                            enableTrendVolume: pendingTrendSync.enableVolumeFilter,
                            trendVolumeMultiplier: pendingTrendSync.volumeMultiplier,
                        }));
                        useBotStore.getState().setPendingTrendFinderSync(null);
                    }
                    const pendingFiboSync = useBotStore.getState().pendingAutoFiboSync;
                    if (pendingFiboSync && pendingFiboSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingFiboSync.timestamp < 60000) {
                        const supportedFiboTfs = ['1m', '3m', '5m', '15m', '1h', '4h'];
                        setForm(prev => ({
                            ...prev,
                            enableAutoFiboTp: true,
                            autoFiboTimeframe: supportedFiboTfs.includes(pendingFiboSync.timeframe) ? pendingFiboSync.timeframe : prev.autoFiboTimeframe,
                            autoFiboLookback: Math.min(150, Math.max(10, pendingFiboSync.lookback)),
                            autoFiboTargetLevel: pendingFiboSync.targetLevel,
                        }));
                        useBotStore.getState().setPendingAutoFiboSync(null);
                    }
                    const pendingEmaSync = useBotStore.getState().pendingEmaSync;
                    if (pendingEmaSync && pendingEmaSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingEmaSync.timestamp < 60000) {
                        const supportedDualTfs = ['1s', '1m', '3m', '5m', '15m', '1h'];
                        setForm(prev => ({
                            ...prev,
                            enableDualEngine: true,
                            dualEngineMode: 'Classic',
                            dualEngineTimeframe: supportedDualTfs.includes(pendingEmaSync.timeframe) ? pendingEmaSync.timeframe : prev.dualEngineTimeframe,
                            dualEngineEmaFilter: pendingEmaSync.mode === 'mtf',
                            dualEngineEmaLength: pendingEmaSync.period,
                            dualEngineTripleEmaFilter: pendingEmaSync.mode === 'ribbon',
                            dualEngineEmaFast: pendingEmaSync.ribbonPeriods[0],
                            dualEngineEmaMed: pendingEmaSync.ribbonPeriods[1],
                            dualEngineEmaSlow: pendingEmaSync.ribbonPeriods[2],
                        }));
                        useBotStore.getState().setPendingEmaSync(null);
                    }
                    const pendingSmcSync = useBotStore.getState().pendingSmcSync;
                    if (pendingSmcSync && pendingSmcSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingSmcSync.timestamp < 60000) {
                        const supportedWickTfs = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d'];
                        const syncedDir =
                            pendingSmcSync.swingBias === 'bullish' && pendingSmcSync.internalBias !== 'bearish'
                                ? 'long'
                                : pendingSmcSync.swingBias === 'bearish' && pendingSmcSync.internalBias !== 'bullish'
                                    ? 'short'
                                    : 'auto';
                        setForm(prev => ({
                            ...prev,
                            enableTrendFilter: true,
                            trendFilterMode: 'fixed',
                            trendFilterLookback: Math.min(2000, Math.max(20, pendingSmcSync.swingLength)),
                            enableWickSr: true,
                            wickSrModes: ['bounce', 'sweep'],
                            wickSrTimeframe: supportedWickTfs.includes(pendingSmcSync.timeframe) ? pendingSmcSync.timeframe : prev.wickSrTimeframe,
                            enableAbsorption: pendingSmcSync.enableSweepAbsorption ? true : prev.enableAbsorption,
                            positionDirection: symbol.includes(':') ? syncedDir : prev.positionDirection,
                        }));
                        useBotStore.getState().setPendingSmcSync(null);
                    }
                    hasLoadedBotRef.current = true;
                    const pendingDeltaSync = useBotStore.getState().pendingDeltaProfileSync;
                    if (pendingDeltaSync && pendingDeltaSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingDeltaSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            vpvrEnabled: true,
                            vpvrTolerance: 0.25,
                            enableAbsorption: pendingDeltaSync.enableAbsorption ? true : prev.enableAbsorption,
                            positionDirection: symbol.includes(':') ? pendingDeltaSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingDeltaSync.bias);
                        }
                        useBotStore.getState().setPendingDeltaProfileSync(null);
                    }
                    const pendingFpSync = useBotStore.getState().pendingFootprintSync;
                    if (pendingFpSync && pendingFpSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingFpSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            enableObImbalance: true,
                            obImbalanceRatio: Math.max(1.2, Math.min(5.0, Number(pendingFpSync.ratio || 3.0))),
                            enableAbsorption: true,
                            positionDirection: symbol.includes(':') ? pendingFpSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingFpSync.bias);
                        }
                        useBotStore.getState().setPendingFootprintSync(null);
                    }
                    const pendingBubbleSync = useBotStore.getState().pendingTradeBubbleSync;
                    if (pendingBubbleSync && pendingBubbleSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingBubbleSync.timestamp < 60000) {
                        const calibratedThresh = Math.max(10000, Math.min(2000000, Math.round(Number(pendingBubbleSync.notionalUsd || 50000) * 0.5)));
                        setForm(prev => ({
                            ...prev,
                            enableAbsorption: true,
                            absorptionThreshold: calibratedThresh,
                            enableIcebergTrigger: pendingBubbleSync.printCount >= 3 ? true : prev.enableIcebergTrigger,
                            positionDirection: symbol.includes(':') ? pendingBubbleSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingBubbleSync.bias);
                        }
                        useBotStore.getState().setPendingTradeBubbleSync(null);
                    }
                    const pendingSpoofSync = useBotStore.getState().pendingSpoofingSync;
                    if (pendingSpoofSync && pendingSpoofSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingSpoofSync.timestamp < 60000) {
                        const safeSpoofGuardSec = Math.min(30, Math.max(3, Number((pendingSpoofSync.lifetimeSec + 1.5).toFixed(1))));
                        setForm(prev => ({
                            ...prev,
                            spoofTime: safeSpoofGuardSec,
                            enableAbsorption: true,
                            positionDirection: symbol.includes(':') ? pendingSpoofSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingSpoofSync.bias);
                        }
                        useBotStore.getState().setPendingSpoofingSync(null);
                    }
                    const pendingAvwapSync = useBotStore.getState().pendingAnchoredVwapSync;
                    if (pendingAvwapSync && pendingAvwapSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingAvwapSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            enableVWAPSDSnipe: true,
                            vwapSDAnchor: pendingAvwapSync.anchor,
                            vwapSDMultiplier: Math.max(1.0, Math.min(5.0, Number(pendingAvwapSync.multiplier || 2.0))),
                            positionDirection: symbol.includes(':') ? pendingAvwapSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingAvwapSync.bias);
                        }
                        useBotStore.getState().setPendingAnchoredVwapSync(null);
                    }
                    const pendingOibSync = useBotStore.getState().pendingOibSync;
                    if (pendingOibSync && pendingOibSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingOibSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            enableOibFilter: true,
                            minOibThreshold: Math.max(0.5, Math.min(0.95, Number(pendingOibSync.minOibThreshold || 0.65))),
                            positionDirection: symbol.includes(':') ? pendingOibSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingOibSync.bias);
                        }
                        useBotStore.getState().setPendingOibSync(null);
                    }
                    const pendingTpoSync = useBotStore.getState().pendingTpoSync;
                    if (pendingTpoSync && pendingTpoSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingTpoSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            vpvrEnabled: true,
                            vpvrTolerance: 0.25,
                            enableAbsorption: pendingTpoSync.levelType === 'single_print' || pendingTpoSync.levelType === 'val' || pendingTpoSync.levelType === 'vah' ? true : prev.enableAbsorption,
                            positionDirection: symbol.includes(':') ? pendingTpoSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingTpoSync.bias);
                        }
                        useBotStore.getState().setPendingTpoSync(null);
                    }
                    const pendingDivSync = useBotStore.getState().pendingDeltaDivergenceSync;
                    if (pendingDivSync && pendingDivSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingDivSync.timestamp < 60000) {
                        setForm(prev => ({
                            ...prev,
                            enableAbsorption: true,
                            absorptionWindow: Math.max(5, Math.min(30, Number(pendingDivSync.pivotLen || 5) * 2)),
                            positionDirection: symbol.includes(':') ? pendingDivSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingDivSync.bias);
                        }
                        useBotStore.getState().setPendingDeltaDivergenceSync(null);
                    }
                    const pendingWickSync = useBotStore.getState().pendingWickSrSync;
                    if (pendingWickSync && pendingWickSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingWickSync.timestamp < 60000) {
                        const supportedWickTfs = ['1m', '5m', '15m', '1h', '4h', '1d'];
                        setForm(prev => ({
                            ...prev,
                            enableWickSr: true,
                            wickSrModes: pendingWickSync.polarityFlipped ? ['retest', 'bounce'] : ['bounce', 'sweep'],
                            wickSrTimeframe: supportedWickTfs.includes(pendingWickSync.timeframe) ? pendingWickSync.timeframe : prev.wickSrTimeframe,
                            wickSrLookback: Math.max(50, Math.min(1000, Number(pendingWickSync.lookback || 300))),
                            wickSrMinTouches: Math.max(2, Math.min(50, Number(pendingWickSync.minTouches || 3))),
                            wickSrAtrPeriod: Math.max(2, Math.min(100, Number(pendingWickSync.atrPeriod || 14))),
                            wickSrAtrMultiplier: Math.max(0.1, Math.min(3.0, Number(pendingWickSync.atrMultiplier || 0.5))),
                            enableWickSrOib: pendingWickSync.enableOibConfluence,
                            positionDirection: symbol.includes(':') ? pendingWickSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingWickSync.bias);
                        }
                        useBotStore.getState().setPendingWickSrSync(null);
                    }
                    const pendingTzSync = useBotStore.getState().pendingTradingZoneSync;
                    if (pendingTzSync && pendingTzSync.symbol.toUpperCase() === symbol.toUpperCase() && Date.now() - pendingTzSync.timestamp < 60000) {
                        const supportedTzTfs = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d'];
                        const indSnap = useBotStore.getState().indicatorSettings as any;
                        const chartConfirmOnClose = indSnap?.tradingZoneConfirmOnClose !== false;
                        const chartLiveForce = indSnap?.tradingZoneLiveForceArrow !== false;
                        const chartSlClusters = indSnap?.tradingZoneShowSlClusters !== false;
                        const chartFpConfirm = indSnap?.tradingZoneFootprintConfirm !== false;
                        const chartSpikeShield = indSnap?.tradingZoneSpikeShield !== false;
                        setForm(prev => ({
                            ...prev,
                            enableTradingZone: true,
                            tradingZoneTimeframe: supportedTzTfs.includes(pendingTzSync.timeframe) ? pendingTzSync.timeframe : prev.tradingZoneTimeframe,
                            tradingZoneLookback: Math.max(20, Math.min(500, Number(pendingTzSync.lookback || 80))),
                            tradingZoneSensitivity: pendingTzSync.sensitivity || 'balanced',
                            tradingZoneAtrMultiplier: Math.max(0.15, Math.min(2.0, Number(pendingTzSync.atrMultiplier || 0.45))),
                            tradingZoneMinConfidence: Math.max(20, Math.min(99, Number(pendingTzSync.minConfidence || 62))),
                            tradingZoneEnableFakeout: pendingTzSync.enableFakeout !== false,
                            tradingZoneConfirmOnClose: chartConfirmOnClose,
                            tradingZoneUseLiveForce: chartLiveForce,
                            tradingZoneUseSlClusters: chartSlClusters,
                            tradingZoneAntiStopHuntSl: chartSlClusters,
                            tradingZoneFootprintConfirm: chartFpConfirm,
                            tradingZoneSpikeVeto: chartSpikeShield,
                            positionDirection: symbol.includes(':') ? pendingTzSync.bias : prev.positionDirection,
                        }));
                        if (symbol.includes(':')) {
                            setStrategyMode(pendingTzSync.bias);
                        }
                        useBotStore.getState().setPendingTradingZoneSync(null);
                    }
                });
            } catch (e) { }
        }
    }, [isOpen, symbol]);

    // Also consume Delta Profile Sync immediately if modal was already open
    const pendingDeltaSyncLive = useBotStore(state => state.pendingDeltaProfileSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingDeltaSyncLive) return;
        if (pendingDeltaSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingDeltaSyncLive.timestamp >= 60000) return;
        setForm(prev => ({
            ...prev,
            vpvrEnabled: true,
            vpvrTolerance: 0.25,
            enableAbsorption: pendingDeltaSyncLive.enableAbsorption ? true : prev.enableAbsorption,
            positionDirection: symbol.includes(':') ? pendingDeltaSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingDeltaSyncLive.bias);
        }
        useBotStore.getState().setPendingDeltaProfileSync(null);
    }, [isOpen, symbol, pendingDeltaSyncLive]);

    const pendingFpSyncLive = useBotStore(state => state.pendingFootprintSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingFpSyncLive) return;
        if (pendingFpSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingFpSyncLive.timestamp >= 60000) return;
        setForm(prev => ({
            ...prev,
            enableObImbalance: true,
            obImbalanceRatio: Math.max(1.2, Math.min(5.0, Number(pendingFpSyncLive.ratio || 3.0))),
            enableAbsorption: true,
            positionDirection: symbol.includes(':') ? pendingFpSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingFpSyncLive.bias);
        }
        useBotStore.getState().setPendingFootprintSync(null);
    }, [isOpen, symbol, pendingFpSyncLive]);

    const pendingBubbleSyncLive = useBotStore(state => state.pendingTradeBubbleSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingBubbleSyncLive) return;
        if (pendingBubbleSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingBubbleSyncLive.timestamp >= 60000) return;
        const calibratedThresh = Math.max(10000, Math.min(2000000, Math.round(Number(pendingBubbleSyncLive.notionalUsd || 50000) * 0.5)));
        setForm(prev => ({
            ...prev,
            enableAbsorption: true,
            absorptionThreshold: calibratedThresh,
            enableIcebergTrigger: pendingBubbleSyncLive.printCount >= 3 ? true : prev.enableIcebergTrigger,
            positionDirection: symbol.includes(':') ? pendingBubbleSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingBubbleSyncLive.bias);
        }
        useBotStore.getState().setPendingTradeBubbleSync(null);
    }, [isOpen, symbol, pendingBubbleSyncLive]);

    const pendingSpoofSyncLive = useBotStore(state => state.pendingSpoofingSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingSpoofSyncLive) return;
        if (pendingSpoofSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingSpoofSyncLive.timestamp >= 60000) return;
        const safeSpoofGuardSec = Math.min(30, Math.max(3, Number((pendingSpoofSyncLive.lifetimeSec + 1.5).toFixed(1))));
        setForm(prev => ({
            ...prev,
            spoofTime: safeSpoofGuardSec,
            enableAbsorption: true,
            positionDirection: symbol.includes(':') ? pendingSpoofSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingSpoofSyncLive.bias);
        }
        useBotStore.getState().setPendingSpoofingSync(null);
    }, [isOpen, symbol, pendingSpoofSyncLive]);

    const pendingAvwapSyncLive = useBotStore(state => state.pendingAnchoredVwapSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingAvwapSyncLive) return;
        if (pendingAvwapSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingAvwapSyncLive.timestamp >= 60000) return;
        setForm(prev => ({
            ...prev,
            enableVWAPSDSnipe: true,
            vwapSDAnchor: pendingAvwapSyncLive.anchor,
            vwapSDMultiplier: Math.max(1.0, Math.min(5.0, Number(pendingAvwapSyncLive.multiplier || 2.0))),
            positionDirection: symbol.includes(':') ? pendingAvwapSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingAvwapSyncLive.bias);
        }
        useBotStore.getState().setPendingAnchoredVwapSync(null);
    }, [isOpen, symbol, pendingAvwapSyncLive]);

    const pendingOibSyncLive = useBotStore(state => state.pendingOibSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingOibSyncLive) return;
        if (pendingOibSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingOibSyncLive.timestamp >= 60000) return;
        setForm(prev => ({
            ...prev,
            enableOibFilter: true,
            minOibThreshold: Math.max(0.5, Math.min(0.95, Number(pendingOibSyncLive.minOibThreshold || 0.65))),
            positionDirection: symbol.includes(':') ? pendingOibSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingOibSyncLive.bias);
        }
        useBotStore.getState().setPendingOibSync(null);
    }, [isOpen, symbol, pendingOibSyncLive]);

    const pendingTpoSyncLive = useBotStore(state => state.pendingTpoSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingTpoSyncLive) return;
        if (pendingTpoSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingTpoSyncLive.timestamp >= 60000) return;
        setForm(prev => ({
            ...prev,
            vpvrEnabled: true,
            vpvrTolerance: 0.25,
            enableAbsorption: pendingTpoSyncLive.levelType === 'single_print' || pendingTpoSyncLive.levelType === 'val' || pendingTpoSyncLive.levelType === 'vah' ? true : prev.enableAbsorption,
            positionDirection: symbol.includes(':') ? pendingTpoSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingTpoSyncLive.bias);
        }
        useBotStore.getState().setPendingTpoSync(null);
    }, [isOpen, symbol, pendingTpoSyncLive]);

    const pendingDivSyncLive = useBotStore(state => state.pendingDeltaDivergenceSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingDivSyncLive) return;
        if (pendingDivSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingDivSyncLive.timestamp >= 60000) return;
        setForm(prev => ({
            ...prev,
            enableAbsorption: true,
            absorptionWindow: Math.max(5, Math.min(30, Number(pendingDivSyncLive.pivotLen || 5) * 2)),
            positionDirection: symbol.includes(':') ? pendingDivSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingDivSyncLive.bias);
        }
        useBotStore.getState().setPendingDeltaDivergenceSync(null);
    }, [isOpen, symbol, pendingDivSyncLive]);

    const pendingWickSyncLive = useBotStore(state => state.pendingWickSrSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingWickSyncLive) return;
        if (pendingWickSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingWickSyncLive.timestamp >= 60000) return;
        const supportedWickTfs = ['1m', '5m', '15m', '1h', '4h', '1d'];
        setForm(prev => ({
            ...prev,
            enableWickSr: true,
            wickSrModes: pendingWickSyncLive.polarityFlipped ? ['retest', 'bounce'] : ['bounce', 'sweep'],
            wickSrTimeframe: supportedWickTfs.includes(pendingWickSyncLive.timeframe) ? pendingWickSyncLive.timeframe : prev.wickSrTimeframe,
            wickSrLookback: Math.max(50, Math.min(1000, Number(pendingWickSyncLive.lookback || 300))),
            wickSrMinTouches: Math.max(2, Math.min(50, Number(pendingWickSyncLive.minTouches || 3))),
            wickSrAtrPeriod: Math.max(2, Math.min(100, Number(pendingWickSyncLive.atrPeriod || 14))),
            wickSrAtrMultiplier: Math.max(0.1, Math.min(3.0, Number(pendingWickSyncLive.atrMultiplier || 0.5))),
            enableWickSrOib: pendingWickSyncLive.enableOibConfluence,
            positionDirection: symbol.includes(':') ? pendingWickSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingWickSyncLive.bias);
        }
        useBotStore.getState().setPendingWickSrSync(null);
    }, [isOpen, symbol, pendingWickSyncLive]);

    const pendingTzSyncLive = useBotStore(state => state.pendingTradingZoneSync);
    useEffect(() => {
        if (!isOpen || !hasLoadedBotRef.current || !pendingTzSyncLive) return;
        if (pendingTzSyncLive.symbol.toUpperCase() !== symbol.toUpperCase()) return;
        if (Date.now() - pendingTzSyncLive.timestamp >= 60000) return;
        const supportedTzTfs = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d'];
        const indSnapLive = useBotStore.getState().indicatorSettings as any;
        const chartConfirmOnClose = indSnapLive?.tradingZoneConfirmOnClose !== false;
        const chartLiveForce = indSnapLive?.tradingZoneLiveForceArrow !== false;
        const chartSlClusters = indSnapLive?.tradingZoneShowSlClusters !== false;
        const chartFpConfirm = indSnapLive?.tradingZoneFootprintConfirm !== false;
        const chartSpikeShield = indSnapLive?.tradingZoneSpikeShield !== false;
        setForm(prev => ({
            ...prev,
            enableTradingZone: true,
            tradingZoneTimeframe: supportedTzTfs.includes(pendingTzSyncLive.timeframe) ? pendingTzSyncLive.timeframe : prev.tradingZoneTimeframe,
            tradingZoneLookback: Math.max(20, Math.min(500, Number(pendingTzSyncLive.lookback || 80))),
            tradingZoneSensitivity: pendingTzSyncLive.sensitivity || 'balanced',
            tradingZoneAtrMultiplier: Math.max(0.15, Math.min(2.0, Number(pendingTzSyncLive.atrMultiplier || 0.45))),
            tradingZoneMinConfidence: Math.max(20, Math.min(99, Number(pendingTzSyncLive.minConfidence || 62))),
            tradingZoneEnableFakeout: pendingTzSyncLive.enableFakeout !== false,
            tradingZoneConfirmOnClose: chartConfirmOnClose,
            tradingZoneUseLiveForce: chartLiveForce,
            tradingZoneUseSlClusters: chartSlClusters,
            tradingZoneAntiStopHuntSl: chartSlClusters,
            tradingZoneFootprintConfirm: chartFpConfirm,
            tradingZoneSpikeVeto: chartSpikeShield,
            positionDirection: symbol.includes(':') ? pendingTzSyncLive.bias : prev.positionDirection,
        }));
        if (symbol.includes(':')) {
            setStrategyMode(pendingTzSyncLive.bias);
        }
        useBotStore.getState().setPendingTradingZoneSync(null);
    }, [isOpen, symbol, pendingTzSyncLive]);

    useEffect(() => {
        if (isOpen) {
            marketDataService.getAllExchanges()
                .then(exs => setAvailableExchanges(exs))
                .catch(err => console.error("Failed to load exchanges:", err));
        }
    }, [isOpen]);

    // Clamp screen position using actual rendered dimensions so modal never breaches screen bounds
    const clampPos = useCallback((
        rawX: number,
        rawY: number,
        elOverride?: HTMLElement | null
    ) => {
        const winW = typeof window !== 'undefined' ? (window.visualViewport?.width || window.innerWidth) : 1920;
        const winH = typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 1080;
        const modalEl = elOverride || modalContainerRef.current;
        const modalW = modalEl?.offsetWidth || Math.min(620, winW - 12);
        const modalH = modalEl?.offsetHeight || 778;

        const leftMargin = 6;
        const rightMargin = 6;
        const isTabletOrSmall = winH < 920 || winW < 1200;
        const topMargin = isTabletOrSmall ? 6 : 10;
        const bottomMargin = isTabletOrSmall ? 8 : 14;

        const minX = leftMargin;
        const maxX = Math.max(minX, winW - modalW - rightMargin);

        const isPhoneUI = typeof document !== 'undefined' && document.documentElement.classList.contains('mobile-phone-ui');
        const minY = topMargin;
        const minUsableH = 260;
        const effectiveH = Math.min(modalH, Math.max(minUsableH, winH - minUsableH));
        const maxY = isPhoneUI
            ? Math.max(minY, winH - 110)
            : Math.max(minY, winH - effectiveH - bottomMargin);

        return {
            x: Math.max(minX, Math.min(maxX, Math.round(rawX))),
            y: Math.max(minY, Math.min(maxY, Math.round(rawY)))
        };
    }, []);

    // Synchronize modal position and observe live DOM dimension changes
    useEffect(() => {
        if (!isOpen || typeof window === 'undefined') return;
        const modalEl = modalContainerRef.current;
        if (!modalEl) return;

        const syncModalPositionAndHeight = () => {
            if (dragRef.current.isDragging) return;
            const winW = window.visualViewport?.width || window.innerWidth;
            const winH = window.visualViewport?.height || window.innerHeight;
            const isTabletOrSmall = winH < 920 || winW < 1200;
            const topMargin = isTabletOrSmall ? 6 : 10;
            const bottomMargin = isTabletOrSmall ? 8 : 14;
            const compactMaxCap = isTabletOrSmall ? 720 : 778;

            const isPhoneUI = document.documentElement.classList.contains('mobile-phone-ui');
            const clamped = clampPos(modalPos.x, modalPos.y, modalEl);
            const maxH = isPhoneUI
                ? Math.max(300, Math.round(winH * 0.74))
                : Math.max(260, Math.min(compactMaxCap, Math.round(winH - topMargin - bottomMargin)));

            modalEl.style.transform = `translate3d(${clamped.x}px, ${clamped.y}px, 0)`;
            modalEl.style.maxHeight = `${maxH}px`;
            dragRef.current.currentX = clamped.x;
            dragRef.current.currentY = clamped.y;

            if (clamped.x !== modalPos.x || clamped.y !== modalPos.y) {
                setModalPos(clamped);
            }
        };

        syncModalPositionAndHeight();

        const resizeObserver = new ResizeObserver(() => {
            syncModalPositionAndHeight();
        });

        resizeObserver.observe(modalEl);

        const onWindowResize = () => {
            syncModalPositionAndHeight();
        };

        window.addEventListener('resize', onWindowResize);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', onWindowResize);
        }
        return () => {
            resizeObserver.disconnect();
            window.removeEventListener('resize', onWindowResize);
            if (window.visualViewport) {
                window.visualViewport.removeEventListener('resize', onWindowResize);
            }
        };
    }, [isOpen, clampPos, modalPos.x, modalPos.y]);

    // Ultra-Smooth 120fps GPU Mouse & Touch Drag Handler (Zero React re-renders during drag)
    const handleStartDrag = useCallback((e: React.MouseEvent | React.TouchEvent) => {
        const isTouch = 'touches' in e;
        if (!isTouch && (e as React.MouseEvent).button !== 0) return;

        const target = e.target as HTMLElement;
        if (target.closest('button') || target.closest('input') || target.closest('select') || target.closest('textarea') || target.closest('[data-no-drag="true"]')) {
            return;
        }

        const startClientX = isTouch ? e.touches[0]?.clientX : (e as React.MouseEvent).clientX;
        const startClientY = isTouch ? e.touches[0]?.clientY : (e as React.MouseEvent).clientY;
        if (startClientX === undefined || startClientY === undefined) return;

        if (!isTouch && e.cancelable) {
            e.preventDefault();
        }
        e.stopPropagation();

        activeDragCleanupRef.current?.();

        const modalEl = modalContainerRef.current;
        const winW = typeof window !== 'undefined' ? (window.visualViewport?.width || window.innerWidth) : 1920;
        const winH = typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 1080;
        const modalW = modalEl?.offsetWidth || Math.min(620, winW - 12);
        const modalH = modalEl?.offsetHeight || 778;
        const isTabletOrSmall = winH < 920 || winW < 1200;
        const topMargin = isTabletOrSmall ? 6 : 10;
        const bottomMargin = isTabletOrSmall ? 8 : 14;

        const minUsableH = 260;
        const effectiveH = Math.min(modalH, Math.max(minUsableH, winH - topMargin - bottomMargin));

        const drag = dragRef.current;
        drag.isDragging = true;
        drag.startX = startClientX;
        drag.startY = startClientY;
        drag.originX = modalPos.x;
        drag.originY = modalPos.y;
        drag.currentX = modalPos.x;
        drag.currentY = modalPos.y;
        const isPhoneUI = typeof document !== 'undefined' && document.documentElement.classList.contains('mobile-phone-ui');
        drag.minX = 6;
        drag.maxX = Math.max(drag.minX, winW - modalW - 6);
        drag.minY = topMargin;
        drag.maxY = isPhoneUI
            ? Math.max(drag.minY, winH - 110)
            : Math.max(drag.minY, winH - effectiveH - bottomMargin);

        beginFloatingModalDrag(modalEl);

        const applyMove = (clientX: number, clientY: number) => {
            if (!drag.isDragging) return;
            const rawX = drag.originX + (clientX - drag.startX);
            const rawY = drag.originY + (clientY - drag.startY);

            const clampedX = Math.round(Math.max(drag.minX, Math.min(drag.maxX, rawX)));
            const clampedY = Math.round(Math.max(drag.minY, Math.min(drag.maxY, rawY)));
            if (clampedX === drag.currentX && clampedY === drag.currentY) return;

            drag.currentX = clampedX;
            drag.currentY = clampedY;

            if (modalContainerRef.current) {
                modalContainerRef.current.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0)`;
            }
        };

        const onMouseMove = (mv: MouseEvent) => {
            applyMove(mv.clientX, mv.clientY);
        };

        const onTouchMove = (tv: TouchEvent) => {
            if (!drag.isDragging) return;
            if (tv.cancelable) tv.preventDefault();
            const touch = tv.touches[0];
            if (!touch) return;
            applyMove(touch.clientX, touch.clientY);
        };

        let cleanedUp = false;
        const cleanupDrag = () => {
            if (cleanedUp) return;
            cleanedUp = true;
            drag.isDragging = false;
            endFloatingModalDrag(modalEl);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onUp);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onUp);
            window.removeEventListener('touchcancel', onUp);
            window.removeEventListener('blur', onUp);
            if (activeDragCleanupRef.current === cleanupDrag) {
                activeDragCleanupRef.current = null;
            }
        };

        const onUp = () => {
            if (!drag.isDragging) {
                cleanupDrag();
                return;
            }
            const finalX = drag.currentX;
            const finalY = drag.currentY;
            cleanupDrag();

            setModalPos({ x: finalX, y: finalY });
            hasUserDraggedModalRef.current = true;
            try {
                localStorage.setItem('cosmo_wallhunter_modal_pos_v2', JSON.stringify({ x: finalX, y: finalY }));
            } catch {}
        };

        activeDragCleanupRef.current = cleanupDrag;

        window.addEventListener('mousemove', onMouseMove, { passive: true });
        window.addEventListener('mouseup', onUp);
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('touchend', onUp);
        window.addEventListener('touchcancel', onUp);
        window.addEventListener('blur', onUp);
    }, [modalPos.x, modalPos.y]);

    useEffect(() => {
        if (!isOpen) {
            activeDragCleanupRef.current?.();
        }
    }, [isOpen]);

    useEffect(() => {
        return () => {
            activeDragCleanupRef.current?.();
        };
    }, []);

    if (!isOpen || typeof document === 'undefined') return null;

    const handleAutoDetect = async () => {
        setIsLoading(true);
        setErrorMsg('Detecting optimal parameters...');

        try {
            // 1. Fetch Deep Order Book (limit=200)
            const detectSymbol = form.enableProxyWall ? effectiveProxySymbol : form.symbol;
            const detectExchange = form.enableProxyWall && form.proxyExchange ? form.proxyExchange : form.exchange;
            const deepBook = await marketDepthService.getRawOrderBook(detectSymbol, detectExchange, 200);
            const deepBids = deepBook.bids || [];
            const deepAsks = deepBook.asks || [];

            // 2. Fetch OHLCV for ATR Calculation (1h timeframe, 30 candles)
            const ohlcv = await marketDepthService.getOHLCV(detectSymbol.toUpperCase(), detectExchange.toLowerCase(), '1h', 30);

            // 3. Fetch Real Trading Fee (if API Key attached)
            if (!form.isPaper && form.apiKeyId) {
                try {
                    const feeData = await portfolioService.fetchTradingFee(form.apiKeyId, form.symbol);
                    if (feeData) {
                        const rtFee = feeData.maker + feeData.taker;
                        setLiveFeeRate(rtFee);
                        console.log("Live account fees fetched:", feeData, "RT fee:", rtFee);
                    }
                } catch (e) {
                    console.error("Warning: Failed to fetch live fee", e);
                    setLiveFeeRate(null);
                }
            } else {
                setLiveFeeRate(null);
            }

            let optimalVol = form.vol;
            let optimalSpread = form.spread;
            let optimalAmount = form.amount;
            let optimalIcebergVol = form.icebergMinAbsorbedVol;

            if (deepBids.length > 0 && deepAsks.length > 0) {
                const bestBid = deepBids[0].price;
                const bestAsk = deepAsks[0].price;
                const currentMarketSpread = bestAsk - bestBid;
                const currentPrice = bestBid;

                // Determine dynamic precision based on price
                let dynamicStep = 0.01;
                let displayDigits = 2;
                if (currentPrice < 0.000000001) { dynamicStep = 0.00000000001; displayDigits = 11; }
                else if (currentPrice < 0.00000001) { dynamicStep = 0.0000000001; displayDigits = 10; }
                else if (currentPrice < 0.0000001) { dynamicStep = 0.000000001; displayDigits = 9; }
                else if (currentPrice < 0.000001) { dynamicStep = 0.00000001; displayDigits = 8; }
                else if (currentPrice < 0.00001) { dynamicStep = 0.0000001; displayDigits = 7; }
                else if (currentPrice < 0.0001) { dynamicStep = 0.000001; displayDigits = 6; }
                else if (currentPrice < 0.001) { dynamicStep = 0.00001; displayDigits = 5; }
                else if (currentPrice < 1) { dynamicStep = 0.0001; displayDigits = 4; }
                else if (currentPrice < 10) { dynamicStep = 0.001; displayDigits = 3; }
                else if (currentPrice < 100) { dynamicStep = 0.01; displayDigits = 2; }
                else if (currentPrice < 1000) { dynamicStep = 0.1; displayDigits = 1; }
                else { dynamicStep = 1; displayDigits = 0; }

                // --- SMART SPREAD (ATR BASED) ---
                if (ohlcv && ohlcv.length > 15) {
                    const atrData = calculateATR(ohlcv, 14);
                    if (atrData.length > 0) {
                        const currentATR = atrData[atrData.length - 1].value;
                        // Use 25% of ATR as a starting point for scalping spread
                        const atrSpread = currentATR * 0.25;
                        // Ensure spread is at least slightly wider than the current market spread
                        optimalSpread = Math.max(currentMarketSpread * 1.5, atrSpread);
                    } else {
                        optimalSpread = currentMarketSpread + (bestAsk * 0.001);
                    }
                } else {
                    optimalSpread = currentMarketSpread + (bestAsk * 0.001);
                }

                // Final formatting for spread
                optimalSpread = parseFloat(Math.max(dynamicStep, Math.min(dynamicStep * 500, optimalSpread)).toFixed(displayDigits));

                // --- SMART VOLUME (DEEP BOOK ANALYSIS) ---
                const allSizes = [...deepBids.map((b: any) => b.size), ...deepAsks.map((a: any) => a.size)];
                if (allSizes.length > 0) {
                    // Sort sizes to find percentiles
                    allSizes.sort((a, b) => a - b);
                    // Use 90th percentile as the "Wall" threshold - this is a high volume level
                    const p90Idx = Math.floor(allSizes.length * 0.9);
                    const p90Size = allSizes[p90Idx];

                    // We want to trigger when a wall is detected, so our threshold should be large enough
                    // but not so large that it never triggers. 
                    const calculatedVol = p90Size * 1.2;

                    if (calculatedVol > 10000) optimalVol = Math.round(calculatedVol / 1000) * 1000;
                    else if (calculatedVol > 100) optimalVol = Math.round(calculatedVol / 10) * 10;
                    else optimalVol = parseFloat(calculatedVol.toFixed(2));

                    optimalVol = Math.max(dynamicStep * 10, optimalVol);

                    // Amount based on 10% of typical depth size for safety
                    const avgSize = allSizes.reduce((s, a) => s + a, 0) / allSizes.length;
                    const avgQuoteValue = avgSize * currentPrice;
                    const targetUsdVal = Math.max(10, avgQuoteValue * 0.2);

                    if (tradingMode === 'spot' && strategyMode === 'short') {
                        optimalAmount = parseFloat((targetUsdVal / currentPrice).toFixed(displayDigits > 0 ? displayDigits : 2));
                    } else {
                        optimalAmount = parseFloat(targetUsdVal.toFixed(2));
                    }
                }
                // --- SMART ICEBERG VOLUME (QUOTE VALUE BASED) ---
                // Iceberg absorption must be HARDER to trigger than a normal wall.
                // We use p95 quote value (price × size) of the full order book depth.
                // This ensures only massive institutional absorption qualifies.
                const allQuoteValues = [
                    ...deepBids.map((b: any) => b.price * b.size),
                    ...deepAsks.map((a: any) => a.price * a.size),
                ];
                if (allQuoteValues.length > 0) {
                    allQuoteValues.sort((a, b) => a - b);
                    const p95Idx = Math.floor(allQuoteValues.length * 0.95);
                    const p95QuoteVal = allQuoteValues[p95Idx];
                    // Use 3× the p95 quote value: iceberg must absorb significantly more than a single top-book level
                    const rawIcebergVol = p95QuoteVal * 3;
                    // Round to nearest $5,000 for cleanliness
                    optimalIcebergVol = Math.max(5000, Math.round(rawIcebergVol / 5000) * 5000);
                }
            } // end: if (deepBids.length > 0 && deepAsks.length > 0)

            setForm(prev => ({
                ...prev,
                vol: optimalVol,
                spread: optimalSpread,
                amount: optimalAmount,
                icebergMinAbsorbedVol: optimalIcebergVol,
            }));

            setErrorMsg("✅ Parameters auto-detected!");
            setTimeout(() => setErrorMsg(''), 3000);

        } catch (err: any) {
            console.error("Auto detect failed:", err);
            setErrorMsg("❌ Detection failed: " + (err.response?.data?.detail || err.message));
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeploy = async () => {
        if (!form.isPaper && !form.apiKeyId) {
            setErrorMsg("Please select an API Key for Live Trading.");
            return;
        }
        if (form.enableTradingZone && !isProUser) {
            setErrorMsg("Auto Trading Zone & Breakout Bot requires a Pro or Enterprise plan.");
            return;
        }

        if (form.selectedStrategy !== 'cascading_bb') {
            const hasPrimaryTrigger =
                form.enableWallTrigger ||
                form.enableLiqTrigger ||
                form.enableMlFilter ||
                form.enableGodModeEntryTrigger ||
                form.enableIcebergTrigger ||
                form.enableVWAPSDSnipe ||
                form.enableDualEngine ||
                form.enableWickSr ||
                form.enableTradingZone;

            if (
                !hasPrimaryTrigger &&
                !form.enableUtBot &&
                !form.enableSupertrendBot
            ) {
                setErrorMsg("Please enable at least one Entry Trigger (Orderbook Wall, Liquidation, Iceberg, VWAP SD, ML Filter, Dual Engine, UT Bot, Supertrend, Wick S/R, Auto Trading Zone, or God Mode ML).");
                return;
            }
            if (form.enableUtBot && !form.enableUtEntryTrigger && !hasPrimaryTrigger && !(form.enableSupertrendBot && form.enableSupertrendEntryTrigger)) {
                setErrorMsg("UT Bot Alerts is ON, but 'Entry Trigger' sub-option is OFF. Please enable it to use UT Bot as a trigger.");
                return;
            }
            if (form.enableSupertrendBot && !form.enableSupertrendEntryTrigger && !hasPrimaryTrigger && !(form.enableUtBot && form.enableUtEntryTrigger)) {
                setErrorMsg("Supertrend is ON, but 'Entry Trigger' is OFF. Please enable it to use Supertrend as a trigger.");
                return;
            }
        }

        let whOverriddenHighLatency = false;
        if (!(existingBot && deployMode === 'update')) {
            const latGate = await confirmIfHighLatency({
                actionLabel: `Deploy & Start Bot (${form.symbol})`,
                details: `${form.botName || form.selectedStrategy} • $${form.amount}`,
            });
            if (!latGate.proceed) return;
            whOverriddenHighLatency = latGate.overriddenHighLatency;
        }

        setErrorMsg('');
        setIsLoading(true);

        try {
            const parsedAmountBase = form.amount_base !== '' ? parseFloat(String(form.amount_base)) : NaN;
            const defaultName = `${tradingMode === 'futures' ? 'Perp Hunter' : 'L2 Hunter'}: ${form.symbol}`;
            const payload = {
                name: form.botName && form.botName.trim() !== '' ? form.botName.trim() : defaultName,
                description: `Orderbook & Liquidation Scalping Hunter (${tradingMode.toUpperCase()})`,
                exchange: form.exchange,
                market: form.symbol,
                strategy: form.selectedStrategy,
                timeframe: "1m",
                trade_value: form.amount,
                trade_unit: "QUOTE",
                api_key_id: form.isPaper ? null : form.apiKeyId,
                is_paper_trading: form.isPaper,
                config: {
                    trading_mode: tradingMode, // Spot vs Futures Isolation Flag
                    strategy_mode: strategyMode, // Accumulation mode
                    break_percentage: form.breakPercentage,
                    cascading_tp_mode: form.cascadingTpMode,
                    band_tolerance: form.bandTolerance,

                    // Proxy Orderbook Routing (Cross-Exchange Support)
                    enable_proxy_wall: form.enableProxyWall,
                    proxy_exchange: form.enableProxyWall ? form.proxyExchange : null,
                    proxy_symbol: form.enableProxyWall ? effectiveProxySymbol : null,

                    amount_per_trade: form.amount,
                    amount_base_per_trade: !Number.isNaN(parsedAmountBase) ? parsedAmountBase : null,
                    target_spread: form.spread,
                    trailing_stop: form.enableTsl ? form.tsl : 0.0,
                    tsl_activation_pct: form.tslActivationPct,
                    vol_threshold: form.vol,
                    risk_pct: form.enableRiskSl ? form.risk : 0.0,
                    use_native_binance_otoco: (tradingMode === 'spot' && (form.exchange === 'binance' || exchange === 'binance') && !form.enableTsl && !form.atrEnabled && !form.enableUtTrailingSl && !form.enableSupertrendTrailingSl) ? Boolean(form.useNativeOtoco) : false,
                    sell_order_type: form.sellOrderType,
                    sl_order_type: form.slOrderType,
                    smart_chase_deviation_pct: form.slOrderType === 'smart_chase' ? form.smartChaseDeviationPct : 0.0,
                    smart_chase_delay_ms: form.slOrderType === 'smart_chase' ? form.smartChaseDelayMs : 1500,
                    smart_chase_max_attempts: form.slOrderType === 'smart_chase' ? form.smartChaseMaxAttempts : 15,
                    min_wall_lifetime: form.spoofTime,
                    partial_tp_pct: form.enablePartialTp ? form.partialTp : 0.0,
                    partial_tp_trigger_pct: form.enablePartialTp ? form.partialTpTriggerPct : 0.0,
                    sl_breakeven_trigger_pct: form.enableBreakevenSl ? form.breakevenTriggerPct : 0.0,
                    sl_breakeven_target_pct: form.enableBreakevenSl ? form.breakevenTargetPct : 0.0,
                    enable_zero_tolerance: form.enableRiskSl && form.risk === 0 ? form.enableZeroTolerance : false,
                    zero_tolerance_ticks: form.zeroToleranceTicks,
                    vpvr_enabled: form.vpvrEnabled,
                    vpvr_tolerance: form.vpvrTolerance,
                    atr_sl_enabled: form.atrEnabled,
                    atr_period: form.atrPeriod,
                    atr_multiplier: form.atrMultiplier,

                    enable_wall_trigger: form.enableWallTrigger,
                    max_wall_distance_pct: form.maxWallDistancePct,
                    enable_liq_trigger: form.enableLiqTrigger,
                    liq_threshold: form.liqThreshold,
                    liq_target_side: form.liqTargetSide,
                    enable_micro_scalp: form.enableMicroScalp,
                    micro_scalp_profit_ticks: form.microScalpProfitTicks,
                    micro_scalp_min_wall: form.microScalpMinWall,
                    trading_sessions: form.tradingSessions,

                    enable_liq_cascade: form.enableLiqCascade,
                    liq_cascade_window: form.liqCascadeWindow,
                    enable_dynamic_liq: form.enableDynamicLiq,
                    dynamic_liq_multiplier: form.dynamicLiqMultiplier,
                    enable_ob_imbalance: form.enableObImbalance,
                    ob_imbalance_ratio: form.obImbalanceRatio,

                    enable_oib_filter: form.enableOibFilter,
                    min_oib_threshold: form.minOibThreshold,
                    enable_dynamic_atr_scalp: form.enableDynamicAtrScalp,
                    micro_scalp_atr_multiplier: form.microScalpAtrMultiplier,

                    follow_btc_liq: form.followBtcLiq,
                    btc_liq_threshold: form.btcLiqThreshold,

                    // Conditionally append Futures config
                    ...(tradingMode === 'futures' && {
                        margin_mode: form.marginMode,
                        leverage: form.leverage,
                        position_direction: form.positionDirection,
                        reduce_only: form.reduceOnly,
                        liquidation_safety_pct: form.liquidationSafetyPct
                    }),

                    // CVD Absorption Confirmation
                    enable_absorption: form.enableAbsorption,
                    absorption_threshold: form.absorptionThreshold,
                    absorption_window: form.absorptionWindow,

                    // Iceberg & Hidden Wall Trigger
                    enable_iceberg_trigger: form.enableIcebergTrigger,
                    iceberg_time_window_secs: form.icebergTimeWindowSecs,
                    iceberg_min_absorbed_vol: form.icebergMinAbsorbedVol,

                    // God Mode ML Trigger
                    enable_god_mode_entry_trigger: form.enableGodModeEntryTrigger,
                    god_mode_long_threshold: form.godModeLongThreshold,
                    god_mode_short_threshold: form.godModeShortThreshold,

                    // BTC Correlation Filter
                    enable_btc_correlation: form.enableBtcCorrelation,
                    btc_correlation_threshold: form.btcCorrelationThreshold,
                    btc_time_window: form.btcTimeWindow,
                    btc_min_move_pct: form.btcMinMovePct,

                    // Adaptive Trend Filter
                    enable_trend_filter: form.enableTrendFilter,
                    trend_filter_mode: form.trendFilterMode,
                    trend_filter_lookback: form.trendFilterLookback,
                    trend_filter_threshold: form.trendFilterThreshold,
                    trend_filter_dev: form.trendFilterDev,
                    enable_trend_volume: form.enableTrendVolume,
                    trend_volume_multiplier: form.trendVolumeMultiplier,

                    // Dual Engine Command Center
                    enable_dual_engine: form.enableDualEngine,
                    dual_engine_mode: form.dualEngineMode,
                    dual_engine_confluence_mode: form.dualEngineConfluenceMode,
                    dual_engine_min_confluence: toSafeInt(form.dualEngineMinConfluence, 3),
                    dual_engine_ema_filter: form.dualEngineEmaFilter,
                    dual_engine_triple_ema_filter: form.dualEngineTripleEmaFilter,
                    dual_engine_rsi_filter: form.dualEngineRsiFilter,
                    dual_engine_candle_filter: form.dualEngineCandleFilter,
                    dual_engine_macd_filter: form.dualEngineMacdFilter,
                    dual_engine_squeeze_filter: form.dualEngineSqueezeFilter,
                    dual_engine_adx_filter: form.dualEngineAdxFilter,
                    dual_engine_vol_filter: form.dualEngineVolFilter,
                    dual_engine_ema_length: toSafeInt(form.dualEngineEmaLength, 100),
                    dual_engine_ema_fast: toSafeInt(form.dualEngineEmaFast, 10),
                    dual_engine_ema_med: toSafeInt(form.dualEngineEmaMed, 15),
                    dual_engine_ema_slow: toSafeInt(form.dualEngineEmaSlow, 27),
                    dual_engine_rsi_length: toSafeInt(form.dualEngineRsiLength, 14),
                    dual_engine_rsi_ob: toSafeInt(form.dualEngineRsiOb, 70),
                    dual_engine_rsi_os: toSafeInt(form.dualEngineRsiOs, 30),
                    dual_engine_macd_fast: toSafeInt(form.dualEngineMacdFast, 12),
                    dual_engine_macd_slow: toSafeInt(form.dualEngineMacdSlow, 26),
                    dual_engine_macd_signal: toSafeInt(form.dualEngineMacdSignal, 9),
                    dual_engine_squeeze_length: toSafeInt(form.dualEngineSqueezeLength, 20),
                    dual_engine_squeeze_bb_mult: toSafeNumber(form.dualEngineSqueezeBbMult, 2.0),
                    dual_engine_squeeze_kc_mult: toSafeNumber(form.dualEngineSqueezeKcMult, 1.5),
                    dual_engine_adx_length: toSafeInt(form.dualEngineAdxLength, 14),
                    dual_engine_adx_threshold: toSafeInt(form.dualEngineAdxThreshold, 25),
                    dual_engine_vol_length: toSafeInt(form.dualEngineVolLength, 20),
                    dual_engine_vol_multiplier: toSafeNumber(form.dualEngineVolMultiplier, 1.5),
                    dual_engine_timeframe: form.dualEngineTimeframe,

                    // Modular UT Bot Alerts
                    enable_ut_trend_filter: form.enableUtBot ? form.enableUtTrendFilter : false,
                    enable_ut_entry_trigger: form.enableUtBot ? form.enableUtEntryTrigger : false,
                    enable_ut_trend_unlock_mode: form.enableUtBot ? form.enableUtTrendUnlockMode : false,
                    enable_ut_trailing_sl: form.enableUtBot ? form.enableUtTrailingSl : false,
                    ut_bot_sensitivity: form.utBotSensitivity,
                    ut_bot_atr_period: form.utBotAtrPeriod,
                    ut_bot_use_heikin_ashi: form.utBotUseHeikinAshi,
                    ut_bot_timeframe: form.utBotTimeframe,
                    ut_bot_candle_close: form.utBotCandleClose,
                    ut_bot_validation_secs: form.utBotValidationSecs,
                    ut_bot_retest_snipe: form.utBotRetestSnipe,

                    // Modular Supertrend
                    enable_supertrend_trend_filter: form.enableSupertrendBot ? form.enableSupertrendTrendFilter : false,
                    enable_supertrend_entry_trigger: form.enableSupertrendBot ? form.enableSupertrendEntryTrigger : false,
                    enable_supertrend_trend_unlock_mode: form.enableSupertrendBot ? form.enableSupertrendTrendUnlockMode : false,
                    enable_supertrend_trailing_sl: form.enableSupertrendBot ? form.enableSupertrendTrailingSl : false,
                    enable_supertrend_exit: form.enableSupertrendBot ? form.enableSupertrendExit : false,
                    supertrend_exit_timeout: form.supertrendExitTimeout,
                    supertrend_period: form.supertrendPeriod,
                    supertrend_multiplier: form.supertrendMultiplier,
                    supertrend_timeframe: form.supertrendTimeframe,
                    supertrend_candle_close: form.supertrendCandleClose,

                    // New Buy Order Logic
                    buy_order_type: form.buyOrderType,
                    limit_buffer: form.limitBuffer,
                    entry_order_timeout: form.entryOrderTimeout,

                    // Smart Wick SR
                    enable_wick_sr: form.enableWickSr,
                    wick_sr_modes: form.wickSrModes,
                    wick_sr_timeframe: form.wickSrTimeframe,
                    wick_sr_sweep_threshold: form.wickSrSweepThreshold,
                    wick_sr_lookback: form.wickSrLookback,
                    wick_sr_min_touches: form.wickSrMinTouches,
                    wick_sr_atr_period: form.wickSrAtrPeriod,
                    wick_sr_atr_multiplier: form.wickSrAtrMultiplier,
                    enable_wick_sr_oib: form.enableWickSrOib,
                    enable_dynamic_wick_tp: form.enableDynamicWickTp,
                    dynamic_tp_frontrun_pct: form.dynamicTpFrontrunPct,

                    // Auto Trading Zone & Breakout/Breakdown Strategy
                    enable_trading_zone: form.enableTradingZone,
                    trading_zone_timeframe: form.tradingZoneTimeframe,
                    trading_zone_lookback: Math.max(20, Math.min(500, toSafeInt(form.tradingZoneLookback, 80))),
                    trading_zone_sensitivity: form.tradingZoneSensitivity,
                    trading_zone_atr_multiplier: Math.max(0.15, Math.min(2.0, toSafeNumber(form.tradingZoneAtrMultiplier, 0.45))),
                    trading_zone_min_confidence: Math.max(20, Math.min(99, toSafeInt(form.tradingZoneMinConfidence, 62))),
                    trading_zone_enable_fakeout: form.tradingZoneEnableFakeout,
                    trading_zone_confirm_on_close: form.tradingZoneConfirmOnClose !== false,
                    trading_zone_use_live_force: isProUser ? form.tradingZoneUseLiveForce !== false : false,
                    trading_zone_early_ignition: isProUser && form.tradingZoneUseLiveForce !== false ? Boolean(form.tradingZoneEarlyIgnition) : false,
                    trading_zone_use_sl_clusters: isProUser ? form.tradingZoneUseSlClusters !== false : false,
                    trading_zone_anti_stop_hunt_sl: isProUser ? form.tradingZoneAntiStopHuntSl !== false : false,
                    trading_zone_footprint_confirm: isProUser ? form.tradingZoneFootprintConfirm !== false : false,
                    trading_zone_spike_veto: isProUser ? form.tradingZoneSpikeVeto !== false : false,
                    trading_zone_spike_veto_threshold: Math.max(45, Math.min(95, toSafeInt(form.tradingZoneSpikeVetoThreshold, 72))),

                    enable_auto_fibo_tp: form.enableAutoFiboTp,
                    auto_fibo_target_level: form.autoFiboTargetLevel,
                    auto_fibo_timeframe: form.autoFiboTimeframe,
                    auto_fibo_lookback: form.autoFiboLookback,

                    // VWAP SD Snipe
                    enable_vwap_sd_snipe: form.enableVWAPSDSnipe,
                    vwap_sd_anchor: form.vwapSDAnchor,
                    vwap_sd_multiplier: form.vwapSDMultiplier,
                    vwap_sd_min_wall: form.vwapSDMinWall,

                    // L2 ML Filter
                    enable_ml_filter: form.enableMlFilter,
                    ml_execution_mode: form.mlExecutionMode,
                    ai_model_id: form.mlModelId,
                    ml_bullish_threshold: form.mlBullishThreshold,
                    ml_bearish_threshold: form.mlBearishThreshold,

                    enable_ta_snapshot: form.enableTaSnapshot,
                    ta_snapshot_timeframe: form.taSnapshotTimeframe,

                    // Advanced Risk Management
                    enable_breakeven_stop: form.enableBreakevenStop,
                    breakeven_type: form.breakevenType,
                    breakeven_activation_pct: toSafeNumber(form.breakevenActivationPct, 1.0),
                    breakeven_fee_buffer_pct: toSafeNumber(form.breakevenFeeBufferPct, 0.2),
                    enable_trailing_breakeven: form.enableTrailingBreakeven,
                    trailing_breakeven_mode: form.trailingBreakevenMode,
                    trailing_breakeven_type: form.trailingBreakevenType,
                    trailing_breakeven_distance: toSafeNumber(form.trailingBreakevenDistance, 0.0),
                    enable_breakeven_cooldown: form.enableBreakevenCooldown,
                    breakeven_cooldown_mins: toSafeNumber(form.breakevenCooldownMins, 15),

                    enable_global_tp: form.enableGlobalTp,
                    global_tp_target: toSafeNumber(form.globalTpTarget, 0.0),
                    global_tp_type: form.globalTpType,
                    global_tp_close_mode: form.globalTpCloseMode,
                    global_tp_action: form.globalTpAction,
                    enable_trailing_global_tp: form.enableTrailingGlobalTp,
                    trailing_global_tp_mode: form.trailingGlobalTpMode,
                    trailing_global_tp_type: form.trailingGlobalTpType,
                    trailing_global_tp_distance: toSafeNumber(form.trailingGlobalTpDistance, 0.0)
                }
            };

            if (existingBot && deployMode === 'update') {
                // UPDATE mode: patch the existing running bot's config
                await botService.updateBot(existingBot.id, payload);
                setTimeout(() => {
                    setIsLoading(false);
                    setErrorMsg("⚡ Live Config Updated Successfully!");
                    setTimeout(() => setErrorMsg(''), 3000);
                }, 1000);
            } else {
                const createdBot = await botService.createBot(payload);
                await botService.controlBot(createdBot.id, 'start', whOverriddenHighLatency ? { confirmHighLatency: true } : undefined);

                setTimeout(() => {
                    setIsLoading(false);
                    if (onDeploySuccess) onDeploySuccess(Number(createdBot.id));
                    else onClose();
                }, 1000);
            }
        } catch (err: any) {
            console.error(err);
            setErrorMsg(err.response?.data?.detail || err.message || "Failed to deploy bot.");
            setIsLoading(false);
        }
    };

    const handleFormChange = (field: string, value: any) => {
        if (activePresetId) setActivePresetId(null);
        if (field === 'enableUtBot' && value === true) {
            // Auto-enable Entry Trigger if no other triggers are active to improve UX
            if (!form.enableWallTrigger && !form.enableLiqTrigger && !form.enableSupertrendBot) {
                setForm(prev => ({ ...prev, enableUtBot: true, enableUtEntryTrigger: true }));
                return;
            }
        }
        if (field === 'enableSupertrendBot' && value === false) {
            // Reset all sub-flags when parent module is disabled to prevent ghost configurations
            setForm(prev => ({
                ...prev,
                enableSupertrendBot: false,
                enableSupertrendTrendFilter: false,
                enableSupertrendEntryTrigger: false,
                enableSupertrendTrendUnlockMode: false,
                enableSupertrendTrailingSl: false,
                enableSupertrendExit: false,
            }));
            return;
        }
        if (field === 'enableSupertrendBot' && value === true) {
            // Auto-enable Entry Trigger if no other triggers are active
            if (!form.enableWallTrigger && !form.enableLiqTrigger && !form.enableUtBot) {
                setForm(prev => ({ ...prev, enableSupertrendBot: true, enableSupertrendEntryTrigger: true }));
                return;
            }
        }
        if (field === 'enableDualEngine' && value === false) {
            // Reset all sub-flags when Dual Engine is disabled
            setForm(prev => ({
                ...prev,
                enableDualEngine: false,
                dualEngineEmaFilter: false,
                dualEngineTripleEmaFilter: false,
                dualEngineRsiFilter: false,
                dualEngineCandleFilter: false,
                dualEngineMacdFilter: false,
                dualEngineSqueezeFilter: false,
                dualEngineAdxFilter: false,
                dualEngineVolFilter: false,
                dualEngineConfluenceMode: false,
            }));
            return;
        }
        if (field === 'enableDualEngine' && value === true) {
            setForm(prev => ({
                ...prev,
                enableDualEngine: true,
                dualEngineEmaFilter: true,
                dualEngineRsiFilter: true,
                dualEngineCandleFilter: true,
                dualEngineMacdFilter: true,
                dualEngineSqueezeFilter: true
            }));
            return;
        }
        if ((field === 'enableTsl' || field === 'atrEnabled' || field === 'enableUtTrailingSl' || field === 'enableSupertrendTrailingSl') && value === true) {
            setForm(prev => ({ ...prev, [field]: true, useNativeOtoco: false }));
            return;
        }
        if (field === 'useNativeOtoco' && value === true) {
            setForm(prev => ({
                ...prev,
                useNativeOtoco: true,
                enableTsl: false,
                atrEnabled: false,
                enableUtTrailingSl: false,
                enableSupertrendTrailingSl: false,
            }));
            return;
        }
        if (field === 'enableProxyWall' && value === true) {
            setForm(prev => ({
                ...prev,
                enableProxyWall: true,
                proxySymbol: prev.proxySymbol || getDefaultProxySymbol(prev.symbol),
            }));
            return;
        }
        setForm(prev => ({ ...prev, [field]: value }));
    };

    const currentPrice = bids.length > 0 ? bids[0].price : (asks.length > 0 ? asks[0].price : 1);

    let dynamicStep = 0.01;
    let displayDigits = 2;
    if (currentPrice < 0.000000001) { dynamicStep = 0.00000000001; displayDigits = 11; }
    else if (currentPrice < 0.00000001) { dynamicStep = 0.0000000001; displayDigits = 10; }
    else if (currentPrice < 0.0000001) { dynamicStep = 0.000000001; displayDigits = 9; }
    else if (currentPrice < 0.000001) { dynamicStep = 0.00000001; displayDigits = 8; }
    else if (currentPrice < 0.00001) { dynamicStep = 0.0000001; displayDigits = 7; }
    else if (currentPrice < 0.0001) { dynamicStep = 0.000001; displayDigits = 6; }
    else if (currentPrice < 0.001) { dynamicStep = 0.00001; displayDigits = 5; }
    else if (currentPrice < 1) { dynamicStep = 0.0001; displayDigits = 4; }
    else if (currentPrice < 10) { dynamicStep = 0.001; displayDigits = 3; }
    else if (currentPrice < 100) { dynamicStep = 0.01; displayDigits = 2; }
    else if (currentPrice < 1000) { dynamicStep = 0.1; displayDigits = 1; }
    else { dynamicStep = 1; displayDigits = 0; }

    const dynamicMax = dynamicStep * 500;

    // --- FEE ESTIMATION LOGIC ---
    const getBaseFeeRate = () => {
        if (liveFeeRate !== null) return liveFeeRate;
        if (form.exchange === 'binance') return useNativeTokenFee ? 0.0015 : 0.002;
        if (form.exchange === 'mexc') return useNativeTokenFee ? 0.0008 : 0.001;
        if (form.exchange === 'kucoin') return useNativeTokenFee ? 0.0032 : 0.004; // Altcoins often 0.2% M/T -> 0.4% RT (20% KCS discount = 0.32%)
        return 0.002; // default 0.2% RT
    };

    const feeRate = getBaseFeeRate();
    const isFutures = tradingMode === 'futures';
    // Calculate PnL based on Amount and Spread
    const tradeValue = isFutures ? form.amount * form.leverage : form.amount;
    const spreadPct = currentPrice > 0 ? (form.spread / currentPrice) : 0;
    const grossProfitUSD = tradeValue * spreadPct;
    const feeUSD = tradeValue * feeRate;
    const netProfitUSD = grossProfitUSD - feeUSD;
    const netProfitPct = form.amount > 0 ? ((netProfitUSD / form.amount) * 100) : 0;

    // --- CURRENCY & DIRECTION SETTINGS ---
    const isShortMode = tradingMode === 'spot' && strategyMode === 'short';
    const tradeDirection = isShortMode || (tradingMode === 'futures' && form.positionDirection === 'short') ? 'short' : 'long';
    const baseCurrency = form.symbol ? form.symbol.split('/')[0] : '';
    const currencyPrefix = isShortMode ? '' : '$';
    const currencySuffix = isShortMode ? ` ${baseCurrency}` : '';

    const handleChangeUiMode = useCallback((nextMode: 'basic' | 'pro') => {
        setUiMode(nextMode);
        if (nextMode === 'basic') {
            setActiveTab('basic');
        }
        try {
            localStorage.setItem('cosmo_wallhunter_ui_mode', nextMode);
        } catch {}
    }, []);

    const handleApplyPreset = useCallback((preset: WallHunterPreset) => {
        setActivePresetId(preset.id);
        setForm((prev) => applyWallHunterPreset(prev, preset, tradingMode));
    }, [tradingMode]);

    // --- ACTIVE ARMED MODULE COUNTERS FOR SAAS TELEMETRY ---
    const triggersArmedCount = [
        form.enableWallTrigger,
        form.enableVWAPSDSnipe,
        form.enableIcebergTrigger,
        form.enableGodModeEntryTrigger,
        form.enableLiqTrigger,
        form.enableMlFilter,
        form.enableUtBot,
        form.enableSupertrendBot,
        form.enableWickSr,
        form.enableTradingZone,
        form.enableDualEngine,
        !form.tradingSessions.includes('None'),
    ].filter(Boolean).length;

    const riskArmedCount = [
        form.enableRiskSl,
        form.enableTsl,
        form.enableAutoFiboTp,
        form.enablePartialTp,
        form.enableBreakevenSl,
        form.useNativeOtoco,
        form.enableBreakevenStop,
        form.enableGlobalTp,
    ].filter(Boolean).length;

    const advArmedCount = [
        form.enableMicroScalp,
        form.enableTaSnapshot,
        form.enableBtcCorrelation,
        form.enableTrendFilter,
        form.vpvrEnabled,
        form.atrEnabled,
    ].filter(Boolean).length;


    return {
        isThermalGuardActive,
        savedKeys,
        isLoading,
        errorMsg,
        activeTab,
        setActiveTab,
        uiMode,
        handleChangeUiMode,
        activePresetId,
        handleApplyPreset,
        useNativeTokenFee,
        setUseNativeTokenFee,
        liveFeeRate,
        mlModels,
        modalPos,
        modalContainerRef,
        handleStartDrag,
        isMinimized,
        setIsMinimized,
        tradingMode,
        setTradingMode,
        strategyMode,
        setStrategyMode,
        isFutures,
        isShortMode,
        tradeDirection,
        availableExchanges,
        cleanQuoteAsset,
        currencyPrefix,
        currencySuffix,
        displayDigits,
        dynamicStep,
        dynamicMax,
        currentPrice,
        effectiveProxySymbol,
        feeRate,
        feeUSD,
        tradeValue,
        spreadPct,
        grossProfitUSD,
        netProfitUSD,
        netProfitPct,
        existingBot,
        deployMode,
        setDeployMode,
        form,
        setForm,
        handleFormChange,
        handleAutoDetect,
        handleDeploy,
        triggersArmedCount,
        riskArmedCount,
        advArmedCount,
    };
}
