import React, { useEffect, useState, useRef, useCallback, FC } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X, Sparkles, Zap, Minus, Maximize2, Shield, Target, Layers, Activity } from 'lucide-react';
import { fetchApiKeys } from '../../../services/settings';
import { botService } from '../../../services/botService';
import { marketDataService } from '../../../services/marketData';
import { marketDepthService } from '../../../services/marketDepthService';
import { portfolioService } from '../../../services/portfolioService';
import { calculateATR } from '../../../utils/indicators';
import { HeatmapSymbolSelector } from './HeatmapSymbolSelector';
import { mlModelsService } from '../../../services/mlModelsService';
import { CustomMLModel } from '../../../types';
import { AdvancedRiskManager } from './AdvancedRiskManager';
import { GodModeBotTriggerSettings } from './GodModeBotTriggerSettings';
import { WallHunterPresetBar } from './WallHunterPresetBar';
import { applyWallHunterPreset, WALLHUNTER_PRESETS, type WallHunterPreset, type WallHunterPresetId } from './wallHunterPresets';
import { useDeviceProfile } from '../../../hooks/useDeviceProfile';
import { useLatencyGuard } from '../../../context/LatencyGuardContext';
import { beginFloatingModalDrag, endFloatingModalDrag } from '../../../hooks/useFloatingModalDrag';
import { FloatingModalCyberFX } from '../../common/FloatingModalCyberFX';
import { useBotStore } from '../../../store/botStore';
import CoinLogo from '@/components/common/CoinLogo';

const getDefaultProxySymbol = (nativeSym: string) =>
    nativeSym ? `${nativeSym.split('/')[0]}/USDT` : 'BTC/USDT';

const parseIntInput = (raw: string): number | '' => {
    if (raw === '') return '';
    const parsed = parseInt(raw, 10);
    return Number.isNaN(parsed) ? '' : parsed;
};

const parseFloatInput = (raw: string): number | '' => {
    if (raw === '') return '';
    const parsed = parseFloat(raw);
    return Number.isNaN(parsed) ? '' : parsed;
};

const toSafeNumber = (val: unknown, fallback: number): number => {
    if (val === '' || val === null || val === undefined) return fallback;
    const parsed = Number(val);
    return Number.isNaN(parsed) ? fallback : parsed;
};

const toSafeInt = (val: unknown, fallback: number): number => {
    if (val === '' || val === null || val === undefined) return fallback;
    const parsed = parseInt(String(val), 10);
    return Number.isNaN(parsed) ? fallback : parsed;
};

export const WallHunterModal: FC<{ isOpen: boolean; onClose: () => void; symbol: string; exchange?: string; bids?: any[]; asks?: any[]; onDeploySuccess?: (botId: number) => void }> = ({ isOpen, onClose, symbol, exchange = 'binance', bids = [], asks = [], onDeploySuccess }) => {
    const { isThermalGuardActive } = useDeviceProfile();
    const { confirmIfHighLatency } = useLatencyGuard();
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
                        const supportedTzTfs = ['1m', '5m', '15m', '1h', '4h', '1d'];
                        setForm(prev => ({
                            ...prev,
                            enableTradingZone: true,
                            tradingZoneTimeframe: supportedTzTfs.includes(pendingTzSync.timeframe) ? pendingTzSync.timeframe : prev.tradingZoneTimeframe,
                            tradingZoneLookback: Math.max(20, Math.min(500, Number(pendingTzSync.lookback || 80))),
                            tradingZoneSensitivity: pendingTzSync.sensitivity || 'balanced',
                            tradingZoneAtrMultiplier: Math.max(0.15, Math.min(2.0, Number(pendingTzSync.atrMultiplier || 0.45))),
                            tradingZoneMinConfidence: Math.max(20, Math.min(99, Number(pendingTzSync.minConfidence || 62))),
                            tradingZoneEnableFakeout: pendingTzSync.enableFakeout !== false,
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
        const supportedTzTfs = ['1m', '5m', '15m', '1h', '4h', '1d'];
        setForm(prev => ({
            ...prev,
            enableTradingZone: true,
            tradingZoneTimeframe: supportedTzTfs.includes(pendingTzSyncLive.timeframe) ? pendingTzSyncLive.timeframe : prev.tradingZoneTimeframe,
            tradingZoneLookback: Math.max(20, Math.min(500, Number(pendingTzSyncLive.lookback || 80))),
            tradingZoneSensitivity: pendingTzSyncLive.sensitivity || 'balanced',
            tradingZoneAtrMultiplier: Math.max(0.15, Math.min(2.0, Number(pendingTzSyncLive.atrMultiplier || 0.45))),
            tradingZoneMinConfidence: Math.max(20, Math.min(99, Number(pendingTzSyncLive.minConfidence || 62))),
            tradingZoneEnableFakeout: pendingTzSyncLive.enableFakeout !== false,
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

        const minY = topMargin;
        const minUsableH = 260;
        const effectiveH = Math.min(modalH, Math.max(minUsableH, winH - minUsableH));
        const maxY = Math.max(minY, winH - effectiveH - bottomMargin);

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

            const clamped = clampPos(modalPos.x, modalPos.y, modalEl);
            const maxH = Math.max(260, Math.min(compactMaxCap, Math.round(winH - topMargin - bottomMargin)));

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
        drag.minX = 6;
        drag.maxX = Math.max(drag.minX, winW - modalW - 6);
        drag.minY = topMargin;
        drag.maxY = Math.max(drag.minY, winH - effectiveH - bottomMargin);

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

    return createPortal(
        <div
            ref={modalContainerRef}
            onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) {
                    (e.currentTarget as HTMLElement).style.animation = 'none';
                    (e.currentTarget as HTMLElement).style.willChange = 'transform';
                }
            }}
            style={{
                left: 0,
                top: 0,
                transform: `translate3d(${modalPos.x}px, ${modalPos.y}px, 0)`,
                maxHeight: typeof window !== 'undefined'
                    ? (() => {
                        const vh = window.visualViewport?.height || window.innerHeight;
                        const vw = window.visualViewport?.width || window.innerWidth;
                        const isSmall = vh < 920 || vw < 1200;
                        const cap = isSmall ? 720 : 778;
                        return `${Math.max(300, Math.min(cap, Math.round(vh - (isSmall ? 14 : 24))))}px`;
                    })()
                    : '778px',
                willChange: 'transform',
                contain: 'layout paint style',
                backfaceVisibility: 'hidden',
            }}
            className={`cosmo-theme-modal fixed ${isMinimized ? 'w-[456px]' : 'w-[610px]'} max-w-[calc(100vw-12px)] rounded-xl border z-[99999] overflow-hidden transition-[width,background-color,border-color] duration-200 select-none flex flex-col ${
                isThermalGuardActive ? 'animate-cosmo-modal-fast' : 'animate-cosmo-modal-amber'
            } ${
                isThermalGuardActive
                    ? 'bg-[#080c16] border-amber-500/45 shadow-[0_14px_36px_rgba(0,0,0,0.92)]'
                    : 'bg-[#070b14] bg-gradient-to-b from-[#0b1120]/95 via-[#070b14]/[0.98] to-[#050811]/[0.98] border-amber-500/40 shadow-[0_14px_40px_rgba(0,0,0,0.85),0_0_24px_rgba(245,158,11,0.18),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl'
            }`}
        >
            <FloatingModalCyberFX color="amber" isThermalGuard={isThermalGuardActive} />

            {/* Top Neon Horizon Accent Line */}
            <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-amber-400 to-cyan-400 opacity-85 shrink-0" />

            {isMinimized ? (
                /* ULTRA-SLIM BOT BUILDER CYBER-HUD PILL */
                <div
                    onMouseDown={handleStartDrag}
                    onTouchStart={handleStartDrag}
                    style={{ touchAction: 'none' }}
                    className="px-2.5 py-2 space-y-1.5 relative z-10 cursor-grab active:cursor-grabbing select-none"
                    title="Drag to move HUD"
                >
                    <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 pointer-events-none flex-wrap">
                            <GripVertical className="w-3 h-3 text-amber-400/80 shrink-0" />
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.9)] animate-pulse shrink-0" />
                            <span className="font-black text-white text-[12px] tracking-tight truncate max-w-[115px]">
                                {form.botName || form.symbol || symbol || 'WallHunter'}
                            </span>
                            <span className={`text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-black border leading-tight shrink-0 ${
                                tradingMode === 'futures'
                                    ? 'bg-orange-500/20 border-orange-400/40 text-orange-300'
                                    : 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                            }`}>
                                {tradingMode === 'futures' ? `${form.leverage || 5}x FUT` : 'SPOT'}
                            </span>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setForm(prev => ({ ...prev, isPaper: !prev.isPaper }));
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                className={`pointer-events-auto text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-black border leading-tight shrink-0 cursor-pointer transition-all ${
                                    form.isPaper
                                        ? 'bg-emerald-500/15 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-300'
                                        : 'bg-rose-500/20 hover:bg-rose-500/35 border-rose-400/50 text-rose-300 animate-pulse'
                                }`}
                                title="Click to toggle SIM (Paper) / REAL (Live API)"
                            >
                                {form.isPaper ? 'SIM' : 'REAL'}
                            </button>
                            {currentPrice > 0 && (
                                <span className="text-emerald-400 font-mono text-[10.5px] font-bold shrink-0">
                                    ${currentPrice >= 1 ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : currentPrice}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0" data-no-drag="true" onPointerDown={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleAutoDetect();
                                }}
                                className="p-1 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 cursor-pointer"
                                title="Auto-Detect Optimal Parameters"
                            >
                                <Sparkles className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsMinimized(false);
                                }}
                                className="p-1 rounded bg-cyan-500/10 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 hover:text-white cursor-pointer"
                                title="Expand WallHunter Bot Terminal"
                            >
                                <Maximize2 className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onClose();
                                }}
                                className="p-1 rounded bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-gray-400 hover:text-rose-300 cursor-pointer"
                                title="Close"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                    </div>

                    <div
                        data-no-drag="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#04070e]/90 border border-white/10"
                    >
                        <div className="flex items-center gap-1.5 text-[9.5px] font-mono min-w-0 flex-wrap">
                            <button
                                type="button"
                                onClick={() => { setActiveTab('basic'); setIsMinimized(false); }}
                                className="text-cyan-200 hover:text-white font-bold cursor-pointer"
                                title="Edit Allocation & Strategy"
                            >
                                {currencyPrefix}{form.amount}{currencySuffix}
                            </button>
                            <span className="text-gray-600">•</span>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('triggers'); setIsMinimized(false); }}
                                className="text-emerald-300 hover:text-emerald-200 font-bold cursor-pointer"
                                title="Edit Entry Triggers"
                            >
                                🎯 {triggersArmedCount}
                            </button>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('risk'); setIsMinimized(false); }}
                                className="text-blue-300 hover:text-blue-200 font-bold cursor-pointer"
                                title="Edit Risk Guards"
                            >
                                🛡️ {riskArmedCount}
                            </button>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('advanced'); setIsMinimized(false); }}
                                className="text-purple-300 hover:text-purple-200 font-bold cursor-pointer"
                                title="Edit Quant Modules"
                            >
                                🔬 {advArmedCount}
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleDeploy}
                            disabled={isLoading}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider text-white cursor-pointer active:scale-95 transition-all shrink-0 ${
                                isLoading
                                    ? 'bg-gray-600 opacity-70 cursor-not-allowed'
                                    : (existingBot && deployMode === 'update')
                                        ? 'bg-gradient-to-r from-blue-500 to-indigo-600'
                                        : tradingMode === 'futures'
                                            ? 'bg-gradient-to-r from-orange-500 to-red-600'
                                            : 'bg-gradient-to-r from-amber-500 to-orange-600'
                            }`}
                        >
                            {isLoading ? 'Working...' : (existingBot && deployMode === 'update') ? '⚙️ Update' : '🚀 Deploy'}
                        </button>
                    </div>
                </div>
            ) : (
            <>
            {/* Unified SaaS Bot Command Header (Draggable Handle) */}
            <div
                onMouseDown={handleStartDrag}
                onTouchStart={handleStartDrag}
                style={{ touchAction: 'none' }}
                className="flex items-center justify-between px-3 py-2 border-b border-amber-500/20 bg-white/[0.03] cursor-grab active:cursor-grabbing select-none shrink-0 gap-2"
                title="Drag to move terminal"
            >
                <div className="flex items-center gap-1.5 pointer-events-none min-w-0 flex-1 overflow-hidden">
                    <GripVertical className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.9)] animate-pulse shrink-0" />
                    <div className="flex flex-col text-left min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-black text-white text-[13.5px] tracking-tight truncate max-w-[175px]">
                                {form.botName || form.symbol || symbol || 'WallHunter'}
                            </span>
                            <span className={`text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-black border leading-tight shrink-0 whitespace-nowrap ${
                                tradingMode === 'futures'
                                    ? 'bg-orange-500/20 border-orange-400/45 text-orange-300'
                                    : 'bg-amber-500/20 border-amber-400/45 text-amber-300'
                            }`}>
                                {tradingMode === 'futures' ? `${form.leverage || 5}x ${(form.marginMode || 'iso').toUpperCase().slice(0, 3)}` : 'SPOT'}
                            </span>
                            <span className="text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-bold border bg-white/[0.05] border-white/10 text-gray-300 leading-tight shrink-0 truncate max-w-[78px]">
                                {form.exchange?.toUpperCase() || exchange?.toUpperCase()}
                            </span>
                            {currentPrice > 0 && (
                                <span className="text-emerald-400 font-mono text-[11.5px] font-extrabold tracking-tight shrink-0 hidden sm:inline">
                                    ${currentPrice >= 1 ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : currentPrice}
                                </span>
                            )}
                        </div>
                        <span className="text-[9.5px] text-gray-400 font-mono tracking-wide truncate">
                            L2 ORDER BOOK SNIPER • {form.selectedStrategy === 'cascading_bb' ? 'CASCADING BB' : 'L2 SCALPING'} • {tradeDirection.toUpperCase()}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            handleAutoDetect();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        disabled={isLoading}
                        className="flex items-center gap-1 bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/45 text-amber-300 px-2 py-1 rounded-md text-[9.5px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_10px_rgba(245,158,11,0.18)] active:scale-95 disabled:opacity-50"
                        title="Auto-detect optimal L2 parameters from order book walls & OHLCV ATR"
                    >
                        <Sparkles className={`w-2.5 h-2.5 text-amber-400 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>AUTO DETECT</span>
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsMinimized(true);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="px-1.5 py-1 rounded-md bg-cyan-500/10 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 hover:text-white transition-all cursor-pointer flex items-center gap-1 font-mono text-[9.5px] font-black uppercase"
                        title="Collapse to compact Bot HUD"
                    >
                        <Minus className="w-3 h-3" />
                        <span>HUD</span>
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="p-1 rounded-md bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-gray-400 hover:text-rose-300 transition-all cursor-pointer"
                        title="Close"
                    >
                        <X className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Slim Execution Mode & Live Est. ROI Telemetry Strip */}
            <div className="px-3 py-1.5 bg-[#04070e]/90 border-b border-white/10 shrink-0 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                    {/* Spot vs Futures Switch */}
                    <div className="flex bg-[#0a101d] p-0.5 rounded-lg border border-white/10">
                        <button
                            type="button"
                            onClick={() => {
                                setTradingMode('spot');
                                if (activePresetId) {
                                    setForm((prev) => ({ ...prev, leverage: 1 }));
                                }
                            }}
                            className={`px-2.5 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer ${
                                tradingMode === 'spot'
                                    ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-[0_0_10px_rgba(245,158,11,0.35)]'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            SPOT
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setTradingMode('futures');
                                if (activePresetId) {
                                    const preset = WALLHUNTER_PRESETS.find((p) => p.id === activePresetId);
                                    if (preset) {
                                        setForm((prev) => ({ ...prev, leverage: preset.recommendedLeverage }));
                                    }
                                }
                            }}
                            className={`px-2.5 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                                tradingMode === 'futures'
                                    ? 'bg-gradient-to-r from-orange-500 to-red-500 text-white shadow-[0_0_10px_rgba(249,115,22,0.35)]'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            <Zap className="w-3 h-3 fill-current" />
                            <span>FUTURES</span>
                        </button>
                    </div>

                    {/* Paper SIM vs Live REAL Quick Toggle */}
                    <div className="flex bg-[#0a101d] p-0.5 rounded-lg border border-white/10">
                        <button
                            type="button"
                            onClick={() => setForm({ ...form, isPaper: true })}
                            className={`px-2 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                                form.isPaper
                                    ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-300'
                                    : 'text-gray-400 hover:text-white border border-transparent'
                            }`}
                            title="Paper Trading Simulation Mode (No real funds at risk)"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${form.isPaper ? 'bg-emerald-400 animate-pulse' : 'bg-gray-600'}`} />
                            <span>SIM</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setForm({ ...form, isPaper: false })}
                            className={`px-2 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                                !form.isPaper
                                    ? 'bg-rose-500/25 border border-rose-400/60 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.25)]'
                                    : 'text-gray-400 hover:text-white border border-transparent'
                            }`}
                            title="Real Live Exchange API Execution Mode"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${!form.isPaper ? 'bg-rose-400 animate-pulse' : 'bg-gray-600'}`} />
                            <span>REAL</span>
                        </button>
                    </div>
                </div>

                {/* Live Est. Net ROI Telemetry Pill */}
                <div className="flex items-center gap-1.5 text-[10.5px] font-mono ml-auto">
                    <span className="text-gray-400">Size: <strong className="text-cyan-200">{currencyPrefix}{form.amount}{currencySuffix}</strong></span>
                    <span className="text-gray-600">•</span>
                    {form.mlExecutionMode === 'advanced' ? (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-300 font-bold text-[9.5px]">
                            🤖 AI TP/SL
                        </span>
                    ) : (
                        <span className={`px-1.5 py-0.5 rounded border font-bold text-[10px] ${
                            netProfitUSD > 0
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                        }`}>
                            Net: {netProfitUSD > 0 ? '+' : ''}{currencyPrefix}{netProfitUSD.toFixed(2)}{currencySuffix} ({netProfitPct > 0 ? '+' : ''}{netProfitPct.toFixed(2)}%)
                        </span>
                    )}
                </div>
            </div>

            {/* 1-Click SaaS Strategy Presets + Basic/Pro Mode Switch */}
            <WallHunterPresetBar
                activePresetId={activePresetId}
                uiMode={uiMode}
                tradingMode={tradingMode}
                onSelectPreset={handleApplyPreset}
                onChangeUiMode={handleChangeUiMode}
            />

            {/* 4-Tab SaaS Navigation Bar (Pro Mode) or Compact Summary Bar (Basic Mode) */}
            {uiMode === 'pro' ? (
            <div className="flex gap-1 px-3 py-1.5 border-b border-white/10 bg-[#050811]/85 overflow-x-auto shrink-0 hide-scrollbar">
                <button
                    type="button"
                    onClick={() => setActiveTab('basic')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'basic'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50 shadow-[0_0_10px_rgba(245,158,11,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Layers className="w-3 h-3" />
                    <span>Strategy</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('triggers')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'triggers'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Target className="w-3 h-3" />
                    <span>Triggers</span>
                    {triggersArmedCount > 0 && (
                        <span className="px-1 py-0.2 rounded bg-emerald-500/25 text-emerald-200 font-mono text-[9px] leading-none">
                            {triggersArmedCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('risk')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'risk'
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-400/50 shadow-[0_0_10px_rgba(59,130,246,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Shield className="w-3 h-3" />
                    <span>Risk</span>
                    {riskArmedCount > 0 && (
                        <span className="px-1 py-0.2 rounded bg-blue-500/25 text-blue-200 font-mono text-[9px] leading-none">
                            {riskArmedCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('advanced')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'advanced'
                            ? 'bg-purple-500/20 text-purple-300 border border-purple-400/50 shadow-[0_0_10px_rgba(168,85,247,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Activity className="w-3 h-3" />
                    <span>Quant</span>
                    {advArmedCount > 0 && (
                        <span className="px-1 py-0.2 rounded bg-purple-500/25 text-purple-200 font-mono text-[9px] leading-none">
                            {advArmedCount}
                        </span>
                    )}
                </button>
            </div>
            ) : (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#050811]/75 shrink-0 text-[10px] font-mono">
                <div className="flex items-center gap-2 text-gray-400 flex-wrap">
                    <span className="text-emerald-300 font-bold">🎯 {triggersArmedCount} Triggers</span>
                    <span>•</span>
                    <span className="text-blue-300 font-bold">🛡️ {riskArmedCount} Risk Guards</span>
                    <span>•</span>
                    <span className="text-purple-300 font-bold">🔬 {advArmedCount} Quant</span>
                </div>
                <button
                    type="button"
                    onClick={() => handleChangeUiMode('pro')}
                    className="text-amber-300 hover:text-amber-200 font-bold underline underline-offset-2 cursor-pointer shrink-0"
                >
                    Customize in Pro →
                </button>
            </div>
            )}

            {/* --- TABS CONTENT --- */}
            <div
                style={{ touchAction: 'pan-y' }}
                className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 custom-scrollbar space-y-2.5"
            >
                    {activeTab === 'basic' && (
                        <div className="animate-fadeIn space-y-2.5">
                            {/* Card 1: Bot Identity & Core Strategy Engine */}
                            <div className="rounded-xl bg-[#04070e]/90 border border-white/10 p-2.5 space-y-2">
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase tracking-wider block">Bot Name (Optional)</label>
                                        <input
                                            className="w-full bg-[#0a101d] px-2.5 py-1.5 rounded-lg text-amber-300 outline-none border border-white/10 focus:border-amber-400/70 text-[12.5px] transition-colors font-mono font-bold h-[34px]"
                                            placeholder="Auto-generated if empty"
                                            value={form.botName}
                                            onChange={(e) => handleFormChange('botName', e.target.value)}
                                            maxLength={50}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase tracking-wider block">Strategy Engine</label>
                                        <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 h-[34px] gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('selectedStrategy', 'wall_hunter')}
                                                className={`flex-1 h-full text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer ${form.selectedStrategy === 'wall_hunter' ? 'bg-amber-500 text-slate-950 shadow-[0_0_10px_rgba(245,158,11,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                                            >
                                                L2 Scalping
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('selectedStrategy', 'cascading_bb')}
                                                className={`flex-1 h-full text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer ${form.selectedStrategy === 'cascading_bb' ? 'bg-purple-600 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                                            >
                                                Cascading BB
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {form.selectedStrategy === 'cascading_bb' && (
                                    <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-white/10 animate-fadeIn">
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase whitespace-nowrap block">Break (%)</label>
                                            <input
                                                type="number"
                                                step="0.1"
                                                className="w-full bg-[#0a101d] px-2 py-1.5 rounded-lg text-amber-300 outline-none border border-white/10 focus:border-cyan-400/60 text-[12.5px] font-mono font-bold"
                                                value={form.breakPercentage}
                                                onChange={(e) => handleFormChange('breakPercentage', parseFloat(e.target.value) || 0)}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase whitespace-nowrap block">Tolerance</label>
                                            <input
                                                type="number"
                                                step="0.05"
                                                className="w-full bg-[#0a101d] px-2 py-1.5 rounded-lg text-amber-300 outline-none border border-white/10 focus:border-cyan-400/60 text-[12.5px] font-mono font-bold"
                                                value={form.bandTolerance}
                                                onChange={(e) => handleFormChange('bandTolerance', parseFloat(e.target.value) || 0)}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase whitespace-nowrap block">TP Mode</label>
                                            <select
                                                className="w-full bg-[#0a101d] px-2 py-1.5 rounded-lg text-white outline-none text-[12.5px] font-semibold border border-white/10 focus:border-cyan-400/60 cursor-pointer"
                                                value={form.cascadingTpMode}
                                                onChange={(e) => handleFormChange('cascadingTpMode', e.target.value)}
                                            >
                                                <option className="bg-[#070b14] text-white" value="dynamic">Dynamic BB</option>
                                                <option className="bg-[#070b14] text-white" value="middle">Middle Band</option>
                                                <option className="bg-[#070b14] text-white" value="fixed">Fixed Spread</option>
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {form.selectedStrategy === 'cascading_bb' && tradingMode === 'futures' && (
                                    <div className="animate-fadeIn space-y-1 pt-1.5 border-t border-white/10">
                                        <label className="text-[10px] font-mono text-cyan-300 font-bold uppercase block">Accumulation Mode</label>
                                        <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 gap-0.5">
                                            <button type="button" onClick={() => setStrategyMode('long')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all cursor-pointer ${strategyMode === 'long' ? 'bg-cyan-500 text-slate-950 shadow' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Long Only</button>
                                            <button type="button" onClick={() => setStrategyMode('short')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all flex items-center justify-center gap-1 cursor-pointer ${strategyMode === 'short' ? 'bg-rose-600 text-white shadow' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Short Only</button>
                                            <button type="button" onClick={() => setStrategyMode('auto')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all flex items-center justify-center gap-1 cursor-pointer ${strategyMode === 'auto' ? 'bg-purple-600 text-white shadow' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Auto (Ping-Pong)</button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Card 2: Execution Account & Live API Key */}
                            {!form.isPaper && (
                                <div className="rounded-xl bg-rose-950/20 border border-rose-500/40 p-2.5 space-y-1.5 animate-fadeIn">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-mono font-black uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                                            Real Exchange API Key ({form.exchange?.toUpperCase()})
                                        </label>
                                        <span className="text-[9.5px] font-mono text-rose-300/80 font-bold">LIVE ORDERS ACTIVE</span>
                                    </div>
                                    <select
                                        className="w-full bg-[#0a101d] border border-amber-500/35 focus:border-amber-400 px-2.5 py-1.5 rounded-lg text-white outline-none text-[12.5px] font-semibold cursor-pointer"
                                        value={form.apiKeyId}
                                        onChange={(e) => setForm({ ...form, apiKeyId: e.target.value })}
                                    >
                                        <option className="bg-[#070b14] text-white" value="">-- Choose Saved API Key --</option>
                                        {savedKeys.filter(k => k.exchange === form.exchange).map(k => (
                                            <option className="bg-[#070b14] text-white" key={k.id} value={k.id}>{k.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* Card 3: Market Routing & Order Execution Types */}
                            <div className="rounded-xl bg-[#04070e]/90 border border-white/10 p-2.5 space-y-2">
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Target Asset</label>
                                        <div className="flex items-center gap-2 w-full bg-[#0a101d] px-2.5 py-1.5 rounded-lg border border-white/10">
                                            <CoinLogo symbol={form.symbol} className="h-4 w-4" />
                                            <input className="w-full bg-transparent text-amber-300 font-mono font-bold outline-none text-[12.5px] min-w-0" value={form.symbol} readOnly />
                                        </div>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Exchange</label>
                                        <select
                                            className="w-full bg-[#0a101d] border border-white/10 focus:border-amber-400/60 px-2 py-1.5 rounded-lg text-white outline-none text-[12.5px] font-semibold cursor-pointer"
                                            value={form.exchange}
                                            onChange={(e) => setForm({ ...form, exchange: e.target.value })}
                                        >
                                            {availableExchanges.length > 0 ? (
                                                availableExchanges.map(ex => (
                                                    <option key={ex} className="bg-[#070b14] text-white" value={ex}>
                                                        {ex.charAt(0).toUpperCase() + ex.slice(1)}
                                                    </option>
                                                ))
                                            ) : (
                                                <>
                                                    <option className="bg-[#070b14] text-white" value="binance">Binance</option>
                                                    <option className="bg-[#070b14] text-white" value="bybit">Bybit</option>
                                                    <option className="bg-[#070b14] text-white" value="okx">OKX</option>
                                                    <option className="bg-[#070b14] text-white" value="mexc">MEXC</option>
                                                </>
                                            )}
                                        </select>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block truncate">
                                            {tradingMode === 'spot' && strategyMode === 'short' ? 'Sell Entry Type' : 'Sell Exit (TP)'}
                                        </label>
                                        <select className="w-full bg-[#0a101d] border border-white/10 rounded-lg px-2 py-1.5 text-white outline-none focus:border-cyan-400/60 text-[12.5px] font-bold cursor-pointer" value={form.sellOrderType} onChange={(e) => handleFormChange('sellOrderType', e.target.value)}>
                                            <option className="bg-[#070b14] text-white" value="market">Market (Normal)</option>
                                            <option className="bg-[#070b14] text-white" value="limit">Limit (Maker)</option>
                                            <option className="bg-[#070b14] text-white" value="marketable_limit">Marketable Limit (MEXC)</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Buy Order Type, Buffer & Timeout */}
                                <div className="flex gap-2 pt-1.5 border-t border-white/10">
                                    <div className="flex-1 space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">
                                            {tradingMode === 'spot' && strategyMode === 'short' ? 'Buy Exit (TP)' : 'Buy Entry Type'}
                                        </label>
                                        <select
                                            className="w-full bg-[#0a101d] border border-white/10 rounded-lg px-2 py-1.5 text-white outline-none focus:border-cyan-400/60 text-[12.5px] font-bold truncate cursor-pointer"
                                            value={form.buyOrderType}
                                            onChange={(e) => handleFormChange('buyOrderType', e.target.value)}
                                        >
                                            <option className="bg-[#070b14]" value="market">Market</option>
                                            <option className="bg-[#070b14]" value="limit">Limit (Maker)</option>
                                            <option className="bg-[#070b14]" value="marketable_limit">Marketable Limit</option>
                                        </select>
                                    </div>
                                    {(form.buyOrderType === 'marketable_limit' || form.sellOrderType === 'marketable_limit') && (
                                        <div className="w-[76px] space-y-1 animate-fadeIn">
                                            <label className="text-[10px] font-mono text-orange-400 font-bold uppercase block">Buffer %</label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                className="w-full bg-orange-500/10 border border-orange-500/35 rounded-lg px-1.5 py-1.5 text-orange-300 outline-none text-center font-mono font-bold text-[12.5px]"
                                                value={form.limitBuffer}
                                                onChange={(e) => handleFormChange('limitBuffer', parseFloat(e.target.value))}
                                            />
                                        </div>
                                    )}
                                    <div className="w-[84px] space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block truncate" title="Max wait time before cancelling an unfilled LIMIT entry order.">
                                            Timeout (s)
                                        </label>
                                        <input
                                            type="number"
                                            className="w-full bg-[#0a101d] border border-white/10 rounded-lg px-1.5 py-1.5 text-white outline-none focus:border-cyan-400/60 font-mono font-bold text-center text-[12.5px]"
                                            value={form.entryOrderTimeout}
                                            onChange={(e) => handleFormChange('entryOrderTimeout', parseFloat(e.target.value) || 0)}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Spot Strategy Mode Selector */}
                            {tradingMode === 'spot' && (
                                <div className="flex flex-col gap-2 p-2.5 bg-[#04070e]/90 border border-white/10 rounded-xl animate-fadeIn">
                                    <div className="flex flex-col w-full space-y-1">
                                        <label className="text-[10px] font-mono text-cyan-300 font-black uppercase tracking-wider">Spot Direction & Inventory Mode</label>
                                        <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 gap-1">
                                            <button type="button" onClick={() => setStrategyMode('long')} className={`flex-1 py-1.5 px-1 text-[10px] font-mono font-bold uppercase rounded-md transition-all whitespace-nowrap cursor-pointer ${strategyMode === 'long' ? 'bg-cyan-500 text-slate-950 shadow-[0_0_8px_rgba(6,182,212,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Long (Quote)</button>
                                            <button type="button" onClick={() => setStrategyMode('short')} className={`flex-1 py-1.5 px-1 text-[10px] font-mono font-bold uppercase rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${strategyMode === 'short' ? 'bg-amber-500 text-slate-950 shadow-[0_0_8px_rgba(245,158,11,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                                <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 14l-7 7m0 0l-7-7m7 7V3" /></svg>
                                                Short (Base)
                                            </button>
                                            <button type="button" onClick={() => setStrategyMode('auto')} className={`flex-1 py-1.5 px-1 text-[10px] font-mono font-bold uppercase rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${strategyMode === 'auto' ? 'bg-purple-600 text-white shadow-[0_0_8px_rgba(147,51,234,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                                <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
                                                Bi-Directional
                                            </button>
                                        </div>
                                    </div>
                                    {strategyMode === 'auto' && (
                                        <div className="p-2 bg-purple-500/10 border border-purple-500/25 rounded-lg flex gap-2 items-start animate-fadeIn">
                                            <div className="bg-purple-500/20 p-1 rounded-md mt-0.5 shrink-0">
                                                <svg className="w-3.5 h-3.5 text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[11px] font-bold text-purple-300 mb-0.5">Bi-Directional (Auto) Mode</h4>
                                                <p className="text-[10px] text-gray-400 leading-snug">
                                                    Requires both {cleanQuoteAsset} and {form.symbol ? form.symbol.split('/')[0] : 'Base Token'} balances to accumulate from Buy Walls and distribute at Sell Walls.
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Futures Margin, Direction & Leverage Card */}
                            {tradingMode === 'futures' && (
                                <div className="animate-fadeIn bg-orange-950/15 border border-orange-500/30 p-2.5 rounded-xl space-y-2.5">
                                    <div className="flex justify-between items-center">
                                        <h3 className="text-[11px] font-mono font-black text-orange-400 uppercase tracking-wider flex items-center gap-1.5">
                                            <Zap className="w-3.5 h-3.5 fill-orange-400" />
                                            Futures Leverage & Routing
                                        </h3>
                                        <span className={`text-[11px] font-mono font-black px-2 py-0.5 rounded border ${form.leverage > 20 ? 'bg-rose-500/20 border-rose-400/50 text-rose-300' : 'bg-orange-500/20 border-orange-400/40 text-orange-300'}`}>
                                            {form.leverage}x
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Margin Mode</label>
                                            <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 gap-0.5">
                                                <button type="button" onClick={() => handleFormChange('marginMode', 'cross')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded cursor-pointer ${form.marginMode === 'cross' ? 'bg-orange-500 text-white' : 'text-gray-400 hover:text-white'}`}>Cross</button>
                                                <button type="button" onClick={() => handleFormChange('marginMode', 'isolated')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded cursor-pointer ${form.marginMode === 'isolated' ? 'bg-orange-500 text-white' : 'text-gray-400 hover:text-white'}`}>Isolated</button>
                                            </div>
                                        </div>
                                        {form.selectedStrategy !== 'cascading_bb' && (
                                            <div className="space-y-1">
                                                <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Direction</label>
                                                <select
                                                    className="w-full bg-[#0a101d] border border-white/10 px-2 py-1 rounded-lg text-white outline-none text-[12px] font-bold cursor-pointer"
                                                    value={form.positionDirection}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        handleFormChange('positionDirection', val);
                                                        if (val === 'auto') handleFormChange('enableObImbalance', true);
                                                    }}
                                                >
                                                    <option className="bg-[#070b14]" value="auto">Auto (Heatmap Based)</option>
                                                    <option className="bg-[#070b14] text-emerald-400" value="long">Long Only</option>
                                                    <option className="bg-[#070b14] text-rose-400" value="short">Short Only</option>
                                                </select>
                                            </div>
                                        )}
                                    </div>

                                    {form.selectedStrategy !== 'cascading_bb' && form.positionDirection === 'auto' && (
                                        <div className="animate-fadeIn bg-[#0a101d] border border-orange-500/30 p-2 rounded-lg">
                                            <div className="flex justify-between items-center mb-1">
                                                <label className="text-[10px] font-mono font-bold text-orange-400 uppercase tracking-tight">Heatmap Imbalance Ratio</label>
                                                <span className="text-[11.5px] font-mono font-bold text-white">{form.obImbalanceRatio}x</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input
                                                    type="range"
                                                    min="1.1"
                                                    max="10.0"
                                                    step="0.1"
                                                    className="flex-1 h-1.5 accent-orange-500 bg-white/10 rounded-lg appearance-none cursor-pointer"
                                                    value={form.obImbalanceRatio}
                                                    onChange={(e) => handleFormChange('obImbalanceRatio', parseFloat(e.target.value))}
                                                />
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    className="w-14 bg-[#04070e] border border-white/10 rounded-md p-1 text-white text-center font-mono text-[12px]"
                                                    value={form.obImbalanceRatio}
                                                    onChange={(e) => handleFormChange('obImbalanceRatio', parseFloat(e.target.value))}
                                                />
                                            </div>
                                        </div>
                                    )}

                                    <div>
                                        <div className="flex justify-between items-end mb-1">
                                            <label className="text-[10px] font-mono font-bold text-gray-400 uppercase">Leverage (1x – 125x)</label>
                                        </div>
                                        <div className="flex gap-2 items-center">
                                            <input type="range" min="1" max="125" step="1" className={`flex-1 h-1.5 rounded-lg appearance-none cursor-pointer ${form.leverage > 20 ? 'accent-rose-500' : 'accent-orange-500'} bg-white/10`} value={form.leverage} onChange={(e) => handleFormChange('leverage', parseInt(e.target.value))} />
                                            <input type="number" min="1" max="125" className="w-16 bg-[#0a101d] border border-white/10 rounded-lg p-1 text-white outline-none focus:border-orange-500 text-center font-mono text-[12.5px] font-bold" value={form.leverage} onChange={(e) => handleFormChange('leverage', parseInt(e.target.value))} />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Card 4: Target Spread, Capital Allocation & Native Fee Discount */}
                            <div className="rounded-xl bg-[#04070e]/90 border border-cyan-500/20 p-2.5 space-y-2.5">
                                <div className={form.mlExecutionMode === 'advanced' ? 'opacity-30 pointer-events-none select-none grayscale transition-all' : ''}>
                                    <div className="flex justify-between items-end mb-1">
                                        <label className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Target Spread Profit</label>
                                        <span className="text-[12px] font-mono font-bold text-cyan-300">
                                            {form.spread.toString().includes('e') ? form.spread.toFixed(12).replace(/\.?0+$/, '') : form.spread} ({(spreadPct * 100).toFixed(2)}%)
                                        </span>
                                    </div>
                                    <div className="flex gap-2 items-center">
                                        <input type="range" min="0" max={dynamicMax} step={dynamicStep} className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400" value={form.spread} onChange={(e) => setForm({ ...form, spread: parseFloat(e.target.value) || 0 })} />
                                        <input type="number" min="0" step={dynamicStep} className="w-24 bg-[#0a101d] border border-white/10 rounded-lg p-1 text-white outline-none focus:border-cyan-400 text-center font-mono font-bold text-[12.5px]" value={form.spread.toString().includes('e') ? form.spread.toFixed(12).replace(/\.?0+$/, '') : form.spread} onChange={(e) => setForm({ ...form, spread: e.target.value === '' ? 0 : parseFloat(e.target.value) })} />
                                    </div>
                                </div>

                                {tradingMode === 'spot' && strategyMode === 'auto' ? (
                                    <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-white/10">
                                        <div className="min-w-0">
                                            <InputField label={`Margin Allocation (${cleanQuoteAsset})`} value={form.amount} onChange={(v: number | '') => setForm({ ...form, amount: v === '' || Number.isNaN(Number(v)) ? 0 : Number(v) })} step={10} />
                                        </div>
                                        <div className="min-w-0">
                                            <InputField label={`Margin Allocation (${form.symbol ? form.symbol.split('/')[0] : 'Base'})`} value={form.amount_base} onChange={(v: number | '') => setForm({ ...form, amount_base: v === '' || Number.isNaN(Number(v)) ? '' : String(v) })} step={1} />
                                            {!form.amount_base && (
                                                <div className="mt-0.5 text-[8.5px] font-mono text-gray-500 italic text-right">
                                                    Auto Calculate
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-1.5 pt-1.5 border-t border-white/10">
                                        <InputField label={`Margin Allocation (${form.symbol ? (tradingMode === 'spot' && strategyMode === 'short' ? form.symbol.split('/')[0] : cleanQuoteAsset) : 'USDT'})`} value={form.amount} onChange={(v: number | '') => setForm({ ...form, amount: v === '' || Number.isNaN(Number(v)) ? 0 : Number(v) })} step={10} />
                                        {!isShortMode && (
                                            <div className="grid grid-cols-5 gap-1">
                                                {[50, 100, 250, 500, 1000].map((preset) => (
                                                    <button
                                                        key={preset}
                                                        type="button"
                                                        onClick={() => setForm({ ...form, amount: preset })}
                                                        className={`py-0.5 rounded text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                                            form.amount === preset
                                                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                                                : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                                                        }`}
                                                    >
                                                        ${preset}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {(form.exchange === 'binance' || form.exchange === 'mexc' || form.exchange === 'kucoin') && (
                                    <div
                                        className="flex items-center gap-2 pt-1 cursor-pointer select-none"
                                        onClick={() => setUseNativeTokenFee(!useNativeTokenFee)}
                                    >
                                        <button
                                            type="button"
                                            className={`w-3.5 h-3.5 flex-shrink-0 rounded border flex items-center justify-center transition-colors cursor-pointer ${useNativeTokenFee ? 'bg-cyan-500 border-cyan-400' : 'border-gray-500'}`}
                                        >
                                            {useNativeTokenFee && <svg className="w-2.5 h-2.5 text-slate-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>}
                                        </button>
                                        <span className="text-[11px] font-mono font-bold text-gray-400 hover:text-gray-200">
                                            Pay fees in {form.exchange === 'binance' ? 'BNB (25% Discount)' : form.exchange === 'mexc' ? 'MX (20% Discount)' : 'KCS (20% Discount)'}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Card 5: Institutional Estimated Profit Analysis KPI Card */}
                            {form.mlExecutionMode !== 'advanced' ? (
                                <div className="bg-[#04070e] p-2.5 rounded-xl border border-cyan-500/25 shadow-[0_0_12px_rgba(6,182,212,0.06)] space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-[10px] font-mono font-black uppercase text-gray-400 flex items-center gap-1.5 tracking-wider">
                                            <svg className="w-3 h-3 text-cyan-400" fill="currentColor" viewBox="0 0 20 20"><path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z" /></svg>
                                            Estimated Trade Yield
                                        </h4>
                                        {liveFeeRate !== null && (
                                            <span className="text-[9px] font-mono text-emerald-300 border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.2 rounded cursor-help" title="Live VIP/Account fee fetched directly from exchange.">
                                                API FEE TIER
                                            </span>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono">
                                        <div className="p-1.5 rounded-lg bg-[#0a101d] border border-white/5">
                                            <span className="text-[9px] text-gray-400 uppercase block">Exposure {isFutures && `(${form.leverage}x)`}</span>
                                            <strong className="text-gray-200">{currencyPrefix}{tradeValue.toFixed(isShortMode ? Math.max(2, displayDigits - 2) : 2)}{currencySuffix}</strong>
                                        </div>
                                        <div className="p-1.5 rounded-lg bg-[#0a101d] border border-white/5">
                                            <span className="text-[9px] text-gray-400 uppercase block">Gross ({(spreadPct * 100).toFixed(2)}%)</span>
                                            <strong className="text-emerald-400">+{currencyPrefix}{grossProfitUSD.toFixed(isShortMode ? Math.max(2, displayDigits) : 2)}{currencySuffix}</strong>
                                        </div>
                                        <div className="p-1.5 rounded-lg bg-[#0a101d] border border-white/5">
                                            <span className="text-[9px] text-gray-400 uppercase block">Fees ({(feeRate * 100).toFixed(3)}%)</span>
                                            <strong className="text-rose-400">-{currencyPrefix}{feeUSD.toFixed(isShortMode ? Math.max(3, displayDigits + 1) : 3)}{currencySuffix}</strong>
                                        </div>
                                    </div>
                                    <div className="pt-1 border-t border-white/10 flex justify-between items-center">
                                        <span className="text-[11px] font-mono font-bold uppercase text-gray-400">Net Est. Profit Per Cycle</span>
                                        <span className={`text-[13px] font-mono font-black ${netProfitUSD > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {netProfitUSD > 0 ? '+' : ''}{currencyPrefix}{netProfitUSD.toFixed(isShortMode ? Math.max(2, displayDigits) : 2)}{currencySuffix} ({netProfitPct > 0 ? '+' : ''}{netProfitPct.toFixed(2)}%)
                                        </span>
                                    </div>
                                </div>
                            ) : (
                                <div className="bg-purple-500/10 p-2.5 rounded-xl border border-purple-500/30 shadow-[0_0_12px_rgba(168,85,247,0.08)]">
                                    <h4 className="text-[10.5px] font-mono font-black uppercase text-purple-300 mb-1 flex items-center gap-1.5">
                                        <span className="text-[13px] animate-pulse">🤖</span> AI Dynamic Exit Mode Active
                                    </h4>
                                    <p className="text-[11px] text-gray-300 leading-snug">
                                        Fixed spread yield is overridden because your ML model dynamically controls Take-Profit & Stop-Loss exits using live L2 order flow.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'triggers' && (
                        <div className="animate-fadeIn space-y-2.5">
                            {/* Interactive Trading Session Filter Chips */}
                            <div className="bg-[#04070e]/90 p-2.5 rounded-xl border border-blue-500/25 space-y-2">
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-mono font-black text-blue-300 uppercase tracking-wider">
                                        🕒 Trading Session Filter (UTC)
                                    </span>
                                    <span className="text-[9.5px] font-mono text-gray-400">
                                        {form.tradingSessions.includes('None') ? '24/7 Continuous' : `${form.tradingSessions.length} Selected`}
                                    </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {[
                                        { id: 'None', label: '24/7 All Hours' },
                                        { id: 'Sydney', label: '🇦🇺 Sydney (22–07)' },
                                        { id: 'Tokyo', label: '🇯🇵 Tokyo (00–09)' },
                                        { id: 'London', label: '🇬🇧 London (08–17)' },
                                        { id: 'New York', label: '🇺🇸 NY (13–22)' },
                                        { id: 'Overlap', label: '🔥 LDN+NY (13–17)' }
                                    ].map(session => {
                                        const isActive = form.tradingSessions.includes(session.id);
                                        return (
                                            <button
                                                key={session.id}
                                                type="button"
                                                onClick={() => {
                                                    let updated = [...form.tradingSessions];
                                                    if (!isActive) {
                                                        if (session.id === 'None') updated = ['None'];
                                                        else {
                                                            updated = updated.filter(s => s !== 'None');
                                                            if (!updated.includes(session.id)) updated.push(session.id);
                                                        }
                                                    } else {
                                                        updated = updated.filter(s => s !== session.id);
                                                        if (updated.length === 0) updated = ['None'];
                                                    }
                                                    handleFormChange('tradingSessions', updated);
                                                }}
                                                className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                                    isActive
                                                        ? 'bg-blue-500/25 border-blue-400/60 text-blue-200 shadow-[0_0_8px_rgba(59,130,246,0.2)]'
                                                        : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                                                }`}
                                            >
                                                {session.label}
                                            </button>
                                        );
                                    })}

                                    <button
                                        type="button"
                                        onClick={() => {
                                            const hasCustom = form.tradingSessions.some(s => s.startsWith('Custom|'));
                                            let updated = form.tradingSessions.filter(s => !s.startsWith('Custom|'));
                                            if (!hasCustom) {
                                                updated = updated.filter(s => s !== 'None');
                                                updated.push('Custom|00:00-00:00');
                                            } else if (updated.length === 0) {
                                                updated = ['None'];
                                            }
                                            handleFormChange('tradingSessions', updated);
                                        }}
                                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                            form.tradingSessions.some(s => s.startsWith('Custom|'))
                                                ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-200'
                                                : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                                        }`}
                                    >
                                        ⏱ Custom UTC
                                    </button>
                                </div>

                                {form.tradingSessions.some(s => s.startsWith('Custom|')) && (
                                    <div className="pt-1 flex items-center gap-2 animate-fadeIn">
                                        <input
                                            type="text"
                                            className="flex-1 bg-[#0a101d] border border-white/15 rounded-lg p-1.5 text-white outline-none focus:border-cyan-400 text-[12px] font-mono"
                                            placeholder="e.g. 14:30-16:00"
                                            value={form.tradingSessions.find(s => s.startsWith('Custom|'))?.split('|')[1] || ''}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                let updated = form.tradingSessions.filter(s => !s.startsWith('Custom|'));
                                                updated.push(`Custom|${val}`);
                                                handleFormChange('tradingSessions', updated);
                                            }}
                                        />
                                        <span className="text-[9.5px] font-mono text-gray-400 shrink-0">HH:MM-HH:MM UTC</span>
                                    </div>
                                )}
                                <p className="text-[9.5px] text-gray-500 leading-tight">
                                    Bot runs while any selected session is active and auto-shuts down with a Telegram alert once all windows end.
                                </p>
                            </div>

                            {/* Triggers remain untouched */}
                            <p className="text-[10px] text-gray-400 uppercase tracking-wider">Select the conditions that will trigger an entry order.</p>

                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableWallTrigger ? 'bg-white/5 border-brand-primary/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableWallTrigger', !form.enableWallTrigger)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableWallTrigger ? 'bg-brand-primary' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableWallTrigger ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">Orderbook Wall</span>
                                    </div>
                                </div>
                                {form.enableWallTrigger && (
                                    <div className="mt-2.5 pl-0.5 space-y-2.5" onClick={e => e.stopPropagation()}>
                                        <div>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Volume Wall Threshold</label>
                                                <span className="text-[12px] font-mono font-bold text-brand-primary">{form.vol.toLocaleString()}</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0" max="10000000" step="1000" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-brand-primary" value={form.vol} onChange={(e) => setForm({ ...form, vol: parseFloat(e.target.value) || 0 })} />
                                                <input type="number" min="0" className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px]" value={form.vol} onChange={(e) => setForm({ ...form, vol: parseFloat(e.target.value) || 0 })} />
                                            </div>
                                        </div>
                                        <div className="bg-black/20 p-2 rounded-lg border border-white/5">
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Max Wall Distance (%)</label>
                                                <span className="text-[12px] font-mono font-bold text-brand-primary">{form.maxWallDistancePct}%</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0.1" max="10.0" step="0.1" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-brand-primary" value={form.maxWallDistancePct} onChange={(e) => setForm({ ...form, maxWallDistancePct: parseFloat(e.target.value) })} />
                                                <input type="number" min="0.1" max="100" step="0.1" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px]" value={form.maxWallDistancePct} onChange={(e) => setForm({ ...form, maxWallDistancePct: parseFloat(e.target.value) })} />
                                            </div>
                                        </div>

                                        {/* --- NEW: PROXY ORDERBOOK ROUTING --- */}
                                        <div className={`p-2 rounded-lg border transition-all ${form.enableProxyWall ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-black/20 border-white/5'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableProxyWall', !form.enableProxyWall)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableProxyWall ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableProxyWall ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Proxy Orderbook Routing (Lead-Lag)
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableProxyWall && (
                                                <div className="mt-2 space-y-2 animate-fadeIn">
                                                    <div className="space-y-1.5">
                                                        <div className="flex flex-col gap-1 z-[100] relative">
                                                            <HeatmapSymbolSelector
                                                                compact
                                                                exchange={form.proxyExchange}
                                                                symbol={effectiveProxySymbol}
                                                                onExchangeChange={(ex) => handleFormChange('proxyExchange', ex)}
                                                                onSymbolChange={(sym) => handleFormChange('proxySymbol', sym)}
                                                            />
                                                        </div>
                                                        <p className="text-[9px] text-gray-500 italic leading-tight">Detects massive walls on the Proxy Market ({form.proxyExchange}) but executes trades on the Native Asset {form.symbol} ({form.exchange}). Multi-exchange tracking enables institutional arbitrage setups.</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* --- NEW: OIB FILTER INTEGRATION --- */}
                                        <div className={`p-2 rounded-lg border transition-all ${form.enableOibFilter ? 'bg-amber-500/10 border-amber-500/50' : 'bg-black/20 border-white/5'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableOibFilter', !form.enableOibFilter)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableOibFilter ? 'bg-amber-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableOibFilter ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Orderbook Imbalance (OIB) Filter
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableOibFilter && (
                                                <div className="mt-2 space-y-2 animate-fadeIn">
                                                    <div>
                                                        <div className="flex justify-between items-end mb-1">
                                                            <label className="text-[10px] font-bold text-gray-400 uppercase">Min L2 Dominance</label>
                                                            <span className="text-[12px] font-mono font-bold text-amber-400">{Math.round(form.minOibThreshold * 100)}%</span>
                                                        </div>
                                                        <div className="flex gap-2 items-center">
                                                            <input type="range" min="0.5" max="0.95" step="0.05" className="flex-1 h-1.5 accent-amber-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.minOibThreshold} onChange={(e) => handleFormChange('minOibThreshold', parseFloat(e.target.value) || 0)} />
                                                            <input type="number" min="0.5" max="0.95" step="0.01" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-amber-500 text-center font-mono text-[13px]" value={form.minOibThreshold} onChange={(e) => handleFormChange('minOibThreshold', parseFloat(e.target.value) || 0)} />
                                                        </div>
                                                        <p className="text-[9px] text-gray-500 mt-1 italic leading-tight">Blocks "Trap" entries. Validates if your entry direction controls at least {Math.round(form.minOibThreshold * 100)}% of the Top 10 Limit Order volumes compared to the opposing side.</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* CVD ABSORPTION CONFIRMATION */}
                                        <div className={`p-2 rounded-lg border transition-all ${form.enableAbsorption ? 'bg-cyan-500/10 border-cyan-500/50' : 'bg-black/20 border-white/5'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableAbsorption', !form.enableAbsorption)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableAbsorption ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableAbsorption ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        CVD Absorption Meta-Confirmation
                                                        <div className="group relative">
                                                            <svg className="w-3 h-3 text-gray-400 cursor-help" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 00-.867.5 1 1 0 11-1.731-1A3 3 0 0113 8a3.001 3.001 0 01-2 2.83V11a1 1 0 11-2 0v-1a1 1 0 011-1 1 1 0 100-2zm0 8a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" /></svg>
                                                            <div className="absolute bottom-full right-0 mb-1.5 w-44 p-2 bg-black border border-white/10 rounded-lg text-[9.5px] text-gray-300 hidden group-hover:block z-50 shadow-xl backdrop-blur-md">
                                                                Triggers ONLY if high market volume (Delta) hits the wall but fails to break it. High probability reversal signal.
                                                            </div>
                                                        </div>
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableAbsorption && (
                                                <div className="mt-2 space-y-2 animate-fadeIn">
                                                    <div>
                                                        <div className="flex justify-between items-end mb-1">
                                                            <label className="text-[10px] font-bold text-gray-400 uppercase">Min. Delta to Absorb ($)</label>
                                                            <span className="text-[12px] font-mono font-bold text-cyan-400">${form.absorptionThreshold.toLocaleString()}</span>
                                                        </div>
                                                        <div className="flex gap-2 items-center">
                                                            <input type="range" min="1000" max="1000000" step="1000" className="flex-1 h-1.5 accent-cyan-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.absorptionThreshold} onChange={(e) => handleFormChange('absorptionThreshold', parseFloat(e.target.value) || 0)} />
                                                            <input type="number" min="0" className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-cyan-500 text-center font-mono text-[13px]" value={form.absorptionThreshold} onChange={(e) => handleFormChange('absorptionThreshold', parseFloat(e.target.value) || 0)} />
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <div className="flex justify-between items-end mb-1">
                                                            <label className="text-[10px] font-bold text-gray-400 uppercase">Analysis Window (sec)</label>
                                                            <span className="text-[12px] font-mono font-bold text-cyan-400">{form.absorptionWindow}s</span>
                                                        </div>
                                                        <input type="range" min="1" max="60" className="w-full h-1.5 accent-cyan-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.absorptionWindow} onChange={(e) => handleFormChange('absorptionWindow', parseInt(e.target.value))} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* VWAP SD SNIPE TRIGGER */}
                            <div className={`p-2.5 rounded-lg border transition-all ${form.enableVWAPSDSnipe ? 'bg-pink-500/10 border-pink-500/50' : 'bg-black/20 border-white/5'}`}>
                                <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableVWAPSDSnipe', !form.enableVWAPSDSnipe)}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableVWAPSDSnipe ? 'bg-pink-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableVWAPSDSnipe ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                            🎯 VWAP SD Confluence Snipe
                                        </span>
                                    </div>
                                </div>
                                {form.enableVWAPSDSnipe && (
                                    <div className="mt-2 space-y-2 animate-fadeIn">
                                        <p className="text-[9px] text-gray-400 italic">Snipes extremely oversold/overbought prices at the 3rd SD band if an orderbook wall confluence exists.</p>
                                        <div className="flex gap-2">
                                            <div className="flex-1">
                                                <div className="flex justify-between items-end mb-0.5">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">Anchor</label>
                                                </div>
                                                <select className="w-full bg-black/40 border border-white/10 p-1 rounded text-white text-[13px]" value={form.vwapSDAnchor} onChange={(e) => handleFormChange('vwapSDAnchor', e.target.value)}>
                                                    <option value="Session">Session</option>
                                                    <option value="Daily">Daily</option>
                                                    <option value="Weekly">Weekly</option>
                                                </select>
                                            </div>
                                            <div className="flex-1">
                                                <div className="flex justify-between items-end mb-0.5">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">Multiplier</label>
                                                    <span className="text-[11px] font-mono text-pink-400">{form.vwapSDMultiplier}x</span>
                                                </div>
                                                <input type="number" min="1.0" max="5.0" step="0.1" className="w-full bg-black/40 border border-white/10 p-1 rounded text-white text-[13px] font-mono text-center" value={form.vwapSDMultiplier} onChange={(e) => handleFormChange('vwapSDMultiplier', parseFloat(e.target.value))} />
                                            </div>
                                        </div>
                                        <div>
                                            <div className="flex justify-between items-end mb-0.5">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Min. Confluence Wall ($)</label>
                                                <span className="text-[11px] font-mono text-pink-400">${form.vwapSDMinWall.toLocaleString()}</span>
                                            </div>
                                            <input type="number" step="1000" className="w-full bg-black/40 border border-white/10 p-1 rounded text-white text-[13px] font-mono text-center" value={form.vwapSDMinWall} onChange={(e) => handleFormChange('vwapSDMinWall', parseInt(e.target.value))} />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ICEBERG / HIDDEN WALL TRIGGER */}
                            <div className={`p-2.5 rounded-lg border transition-all ${form.enableIcebergTrigger ? 'bg-purple-500/10 border-purple-500/50' : 'bg-black/20 border-white/5'}`}>
                                <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('enableIcebergTrigger', !form.enableIcebergTrigger)}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableIcebergTrigger ? 'bg-purple-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableIcebergTrigger ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                            💎 Iceberg / Hidden Wall Trigger
                                            <div className="group relative">
                                                <svg className="w-3 h-3 text-gray-400 cursor-help" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 00-.867.5 1 1 0 11-1.731-1A3 3 0 0113 8a3.001 3.001 0 01-2 2.83V11a1 1 0 11-2 0v-1a1 1 0 011-1 1 1 0 100-2zm0 8a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" /></svg>
                                                <div className="absolute bottom-full right-0 mb-1.5 w-44 p-2 bg-black border border-white/10 rounded-lg text-[9.5px] text-gray-300 hidden group-hover:block z-50 shadow-xl backdrop-blur-md">
                                                    Detects hidden institutional limit orders ("Reloading Walls") by correlating high trade tape volume against persistent orderbook depth. Bypasses standard volume rules for highest-priority entry.
                                                </div>
                                            </div>
                                        </span>
                                    </div>
                                    {form.enableIcebergTrigger && (
                                        <span className="text-[9px] font-bold text-purple-400 bg-purple-500/20 px-1.5 py-0.5 rounded-full">HIGH PRIORITY</span>
                                    )}
                                </div>
                                {form.enableIcebergTrigger && (
                                    <div className="mt-2 space-y-2 animate-fadeIn">
                                        <div>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Min. Absorbed Volume ($)</label>
                                                <span className="text-[12px] font-mono font-bold text-purple-400">${form.icebergMinAbsorbedVol.toLocaleString()}</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="5000" max="2000000" step="5000" className="flex-1 h-1.5 accent-purple-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.icebergMinAbsorbedVol} onChange={(e) => handleFormChange('icebergMinAbsorbedVol', parseFloat(e.target.value) || 0)} />
                                                <input type="number" min="0" className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-purple-500 text-center font-mono text-[13px]" value={form.icebergMinAbsorbedVol} onChange={(e) => handleFormChange('icebergMinAbsorbedVol', parseFloat(e.target.value) || 0)} />
                                            </div>
                                            <p className="text-[9px] text-gray-500 mt-0.5">Total trade $ that must hit a price level before confirming the hidden wall.</p>
                                        </div>
                                        <div>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Detection Window (sec)</label>
                                                <span className="text-[12px] font-mono font-bold text-purple-400">{form.icebergTimeWindowSecs}s</span>
                                            </div>
                                            <input type="range" min="2" max="60" step="1" className="w-full h-1.5 accent-purple-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.icebergTimeWindowSecs} onChange={(e) => handleFormChange('icebergTimeWindowSecs', parseInt(e.target.value))} />
                                            <p className="text-[9px] text-gray-500 mt-0.5">Rolling time window to accumulate and analyse trade tape data.</p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <GodModeBotTriggerSettings
                                enableGodModeEntryTrigger={form.enableGodModeEntryTrigger}
                                godModeLongThreshold={form.godModeLongThreshold}
                                godModeShortThreshold={form.godModeShortThreshold}
                                onChange={handleFormChange}
                            />

                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableLiqTrigger ? 'bg-rose-500/5 border-rose-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableLiqTrigger', !form.enableLiqTrigger)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableLiqTrigger ? 'bg-rose-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableLiqTrigger ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">Liquidation Sniping</span>
                                    </div>
                                </div>
                                {form.enableLiqTrigger && (
                                    <div className="mt-2.5 pl-0.5 space-y-2.5" onClick={e => e.stopPropagation()}>
                                        <div className="bg-black/20 p-2 rounded-lg border border-white/5 space-y-1.5">
                                            <div className="flex justify-between items-center text-[10px] font-bold text-gray-400 uppercase">
                                                <span>Target Liquidation Side</span>
                                            </div>
                                            <div className="flex bg-black/40 rounded-lg p-0.5 border border-white/10">
                                                <button onClick={() => handleFormChange('liqTargetSide', 'auto')} className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.liqTargetSide === 'auto' ? 'bg-brand-primary text-white' : 'text-gray-500 hover:text-white'}`}>Auto</button>
                                                <button onClick={() => handleFormChange('liqTargetSide', 'long')} className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.liqTargetSide === 'long' ? 'bg-red-500 text-white' : 'text-gray-500 hover:text-white'}`}>Long (Dump)</button>
                                                <button onClick={() => handleFormChange('liqTargetSide', 'short')} className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.liqTargetSide === 'short' ? 'bg-green-500 text-white' : 'text-gray-500 hover:text-white'}`}>Short (Pump)</button>
                                            </div>
                                            <p className="text-[9px] text-gray-500 italic mt-0.5 leading-tight">Auto: Normal mode snipes Short liqs (pumps). Accumulate Mode snipes Long liqs (dumps).</p>
                                        </div>

                                        <div className={form.followBtcLiq ? 'opacity-30 pointer-events-none grayscale transition-all' : 'transition-all'}>
                                            <div className="flex justify-between items-end mb-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase">Local Asset Liq. Threshold ($) {form.followBtcLiq && '(Ignored)'}</label>
                                                <span className="text-[12px] font-mono font-bold text-rose-500">${form.liqThreshold.toLocaleString()}</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input
                                                    type="range"
                                                    min="1000"
                                                    max="1000000"
                                                    step="1000"
                                                    className="flex-1 h-1.5 rounded-lg appearance-none cursor-pointer accent-rose-500 bg-white/10"
                                                    value={form.liqThreshold}
                                                    disabled={form.followBtcLiq}
                                                    onChange={(e) => setForm({ ...form, liqThreshold: parseFloat(e.target.value) || 0 })}
                                                />
                                                <input
                                                    type="number"
                                                    min="0"
                                                    className="w-24 bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-rose-500 text-center font-mono text-[13px]"
                                                    value={form.liqThreshold}
                                                    disabled={form.followBtcLiq}
                                                    onChange={(e) => setForm({ ...form, liqThreshold: parseFloat(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>

                                        {/* BTC Follower */}
                                        <div className="bg-black/20 p-2 rounded-lg border border-white/5 space-y-2">
                                            <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('followBtcLiq', !form.followBtcLiq)}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.followBtcLiq ? 'bg-orange-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.followBtcLiq ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider">Follow BTC Liquidation Flux</span>
                                                </div>
                                            </div>
                                            {form.followBtcLiq && (
                                                <div className="animate-fadeIn pt-0.5">
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-gray-400 uppercase">BTC Threshold ($)</label>
                                                        <span className="text-[12px] font-mono font-bold text-orange-400">${form.btcLiqThreshold.toLocaleString()}</span>
                                                    </div>
                                                    <div className="flex gap-2 items-center">
                                                        <input type="range" min="10000" max="5000000" step="10000" className="flex-1 h-1.5 rounded-lg appearance-none cursor-pointer accent-orange-500 bg-white/10" value={form.btcLiqThreshold} onChange={(e) => handleFormChange('btcLiqThreshold', parseFloat(e.target.value))} />
                                                        <input type="number" step="10000" className="w-20 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.btcLiqThreshold} onChange={(e) => handleFormChange('btcLiqThreshold', parseFloat(e.target.value))} />
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Cascade & Dynamic */}
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className={`bg-black/20 p-2 rounded-lg border cursor-pointer transition-colors ${form.enableLiqCascade ? 'border-rose-500/30 bg-rose-500/5' : 'border-white/5'}`} onClick={() => handleFormChange('enableLiqCascade', !form.enableLiqCascade)}>
                                                <span className="text-[10px] font-bold text-white uppercase block mb-1">Cascade Detection</span>
                                                {form.enableLiqCascade ? (
                                                    <div onClick={e => e.stopPropagation()}>
                                                        <div className="flex justify-between text-[10px] mb-1">
                                                            <span className="text-gray-400">WINDOW</span>
                                                            <span className="text-rose-400 font-mono">{form.liqCascadeWindow}s</span>
                                                        </div>
                                                        <input type="range" min="1" max="60" className="w-full h-1 accent-rose-500" value={form.liqCascadeWindow} onChange={(e) => handleFormChange('liqCascadeWindow', parseInt(e.target.value))} />
                                                    </div>
                                                ) : (
                                                    <span className="text-[9px] text-gray-500">Enable to detect liquidations in series</span>
                                                )}
                                            </div>

                                            <div className={`bg-black/20 p-2 rounded-lg border cursor-pointer transition-colors ${form.enableDynamicLiq ? 'border-cyan-500/30 bg-cyan-500/5' : 'border-white/5'}`} onClick={() => handleFormChange('enableDynamicLiq', !form.enableDynamicLiq)}>
                                                <span className="text-[10px] font-bold text-white uppercase block mb-1">Dynamic Adapt</span>
                                                {form.enableDynamicLiq ? (
                                                    <div onClick={e => e.stopPropagation()}>
                                                        <div className="flex justify-between text-[10px] mb-1">
                                                            <span className="text-gray-400">MULT</span>
                                                            <span className="text-cyan-400 font-mono">{form.dynamicLiqMultiplier}x</span>
                                                        </div>
                                                        <input type="range" min="0.5" max="5.0" step="0.1" className="w-full h-1 accent-cyan-500" value={form.dynamicLiqMultiplier} onChange={(e) => handleFormChange('dynamicLiqMultiplier', parseFloat(e.target.value))} />
                                                    </div>
                                                ) : (
                                                    <span className="text-[9px] text-gray-500">Auto-adjust threshold based on volatility</span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Imbalance Filter for Liquidation */}
                                        <div className={`bg-black/20 p-2 rounded-lg border cursor-pointer transition-colors ${form.enableObImbalance ? 'border-amber-500/30 bg-amber-500/5' : 'border-white/5'}`} onClick={() => handleFormChange('enableObImbalance', !form.enableObImbalance)}>
                                            <div className="flex justify-between items-center mb-1">
                                                <span className="text-[10px] font-bold text-white uppercase">Bid/Ask Imbalance Filter</span>
                                                {form.enableObImbalance && <span className="text-[12px] font-mono font-bold text-amber-500">{form.obImbalanceRatio}x</span>}
                                            </div>
                                            {form.enableObImbalance && (
                                                <div onClick={e => e.stopPropagation()} className="animate-fadeIn">
                                                    <input type="range" min="1.1" max="10.0" step="0.1" className="w-full h-1.5 accent-amber-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.obImbalanceRatio} onChange={(e) => handleFormChange('obImbalanceRatio', parseFloat(e.target.value))} />
                                                    <p className="text-[9px] text-gray-500 mt-1 italic">Only trigger if orderbook also shows {form.obImbalanceRatio}x imbalance.</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* --- L2 MACHINE LEARNING FILTER --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableMlFilter ? 'bg-blue-500/5 border-blue-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableMlFilter', !form.enableMlFilter)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableMlFilter ? 'bg-blue-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableMlFilter ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableMlFilter ? 'bg-blue-500/20 text-blue-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">L2 Machine Learning Filter</h4>
                                                <p className="text-[10px] text-gray-400">Validate Orderbook Walls with Pre-Trained AI Models</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableMlFilter && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="bg-black/40 p-2.5 rounded-lg border border-blue-500/20">
                                            <label className="text-[10px] font-bold text-blue-400 uppercase mb-1 flex items-center gap-2">
                                                Select L2 Trained Model
                                            </label>
                                            {mlModels.length === 0 ? (
                                                <p className="text-[12px] text-gray-500 italic">No models found in Registry. Train an AI model first.</p>
                                            ) : (
                                                <select
                                                    className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-blue-500 text-[13px] font-bold"
                                                    value={form.mlModelId}
                                                    onChange={(e) => handleFormChange('mlModelId', e.target.value)}
                                                >
                                                    <option value="" disabled>-- Select a Model --</option>
                                                    {mlModels.map(m => (
                                                        <option key={m.id} value={m.id}>
                                                            {m.name} ({m.modelType}) - v{m.versions?.find(v => v.id === m.activeVersionId)?.version || '1.0'}
                                                        </option>
                                                    ))}
                                                </select>
                                            )}

                                            {/* ML Execution Mode Selector */}
                                            <div className="mt-2 bg-black/60 p-2 rounded-lg border border-white/5">
                                                <div className="flex justify-between items-center mb-1.5">
                                                    <label className="text-[10px] font-bold text-gray-300 uppercase">
                                                        Execution Mode
                                                    </label>
                                                </div>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    <div
                                                        className={`p-1.5 rounded-lg cursor-pointer border text-center transition-all ${form.mlExecutionMode === 'basic' ? 'bg-blue-500/20 border-blue-500/50 text-blue-400' : 'bg-black/40 border-white/10 text-gray-400 hover:border-white/20'}`}
                                                        onClick={() => handleFormChange('mlExecutionMode', 'basic')}
                                                    >
                                                        <p className="text-[11px] font-bold uppercase">Signal Only</p>
                                                        <p className="text-[9px] mt-0.5 opacity-70 leading-tight">Bot handles SL/TP based on Spread/Wick config.</p>
                                                    </div>
                                                    <div
                                                        className={`p-1.5 rounded-lg cursor-pointer border text-center transition-all ${form.mlExecutionMode === 'advanced' ? 'bg-fuchsia-500/20 border-fuchsia-500/50 text-fuchsia-400 shadow-[0_0_10px_rgba(217,70,239,0.2)]' : 'bg-black/40 border-white/10 text-gray-400 hover:border-white/20'}`}
                                                        onClick={() => handleFormChange('mlExecutionMode', 'advanced')}
                                                    >
                                                        <p className="text-[11px] font-bold uppercase">Dynamic Setup</p>
                                                        <p className="text-[9px] mt-0.5 opacity-70 leading-tight">AI enforces optimal SL/TP directly from Multi-Output models or falls back to ATR/Confidence rules.</p>
                                                    </div>
                                                </div>
                                            </div>

                                            {(tradingMode === 'spot' ? strategyMode !== 'short' : form.positionDirection !== 'short') && (
                                                <div className="mt-2 bg-black/60 p-2 rounded-lg border border-white/5">
                                                    <div className="flex justify-between items-center mb-1">
                                                        <label className="text-[10px] font-bold text-gray-300 uppercase">
                                                            Bullish Probability Threshold
                                                        </label>
                                                        <span className="text-[12px] font-mono text-blue-400">{(form.mlBullishThreshold * 100).toFixed(0)}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="0.1" max="0.9" step="0.01"
                                                        value={form.mlBullishThreshold}
                                                        onChange={(e) => handleFormChange('mlBullishThreshold', parseFloat(e.target.value))}
                                                        className="w-full accent-blue-500"
                                                    />
                                                    <p className="text-[9px] text-gray-500 mt-0.5 leading-tight">
                                                        Lowering this (e.g. 0.40) makes the bot take Longs more easily. Higher (e.g. 0.60) makes it stricter. Defaults to 0.50.
                                                    </p>
                                                </div>
                                            )}

                                            {(tradingMode === 'spot' ? strategyMode === 'short' : form.positionDirection !== 'long') && (
                                                <div className="mt-2 bg-black/60 p-2 rounded-lg border border-white/5">
                                                    <div className="flex justify-between items-center mb-1">
                                                        <label className="text-[10px] font-bold text-gray-300 uppercase">
                                                            Bearish Probability Threshold
                                                        </label>
                                                        <span className="text-[12px] font-mono text-fuchsia-400">{(form.mlBearishThreshold * 100).toFixed(0)}%</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="0.1" max="0.9" step="0.01"
                                                        value={form.mlBearishThreshold}
                                                        onChange={(e) => handleFormChange('mlBearishThreshold', parseFloat(e.target.value))}
                                                        className="w-full accent-fuchsia-500"
                                                    />
                                                    <p className="text-[9px] text-gray-500 mt-0.5 leading-tight">
                                                        Higher this (e.g. 0.60) makes the bot take Shorts more easily. Lower (e.g. 0.40) makes it stricter. Defaults to 0.50.
                                                    </p>
                                                </div>
                                            )}

                                            <p className="text-[9px] text-gray-500 mt-1.5 italic leading-tight">
                                                When enabled, the WallHunter will extract L2 state features (Bids/Asks, Imbalance, Spread) and pass them to your Custom AI. It will only fire if the AI predicts "BULLISH" for Longs or "BEARISH" for Shorts. This is the ultimate defense against spoofed walls.
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* --- UT BOT ALERTS INTEGRATION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableUtBot ? 'bg-fuchsia-500/5 border-fuchsia-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableUtBot', !form.enableUtBot)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableUtBot ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableUtBot ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableUtBot ? 'bg-fuchsia-500/20 text-fuchsia-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">UT Bot Alerts (PineScript)</h4>
                                                <p className="text-[10px] text-gray-400">Advanced algorithmic signals based on ATR and RMA</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableUtBot && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="grid grid-cols-2 gap-2 mb-2.5">
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableUtTrendFilter ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtTrendFilter', !form.enableUtTrendFilter)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Trend Filter</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableUtTrendFilter ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableUtEntryTrigger ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtEntryTrigger', !form.enableUtEntryTrigger)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Entry Trigger</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableUtEntryTrigger ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between col-span-2 ${form.enableUtTrailingSl ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtTrailingSl', !form.enableUtTrailingSl)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Dynamic Trailing SL</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableUtTrailingSl ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                        </div>

                                        {form.enableUtEntryTrigger && (
                                            <div className="mb-2.5 animate-fadeIn">
                                                <div className={`p-2 rounded-lg border cursor-pointer transition-all ${form.enableUtTrendUnlockMode ? 'bg-fuchsia-500/20 border-fuchsia-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableUtTrendUnlockMode', !form.enableUtTrendUnlockMode)}>
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-[11px] font-bold text-white uppercase flex items-center gap-1.5">
                                                            <svg className="w-3.5 h-3.5 text-fuchsia-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                                                            Trend Unlock Mode
                                                        </p>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableUtTrendUnlockMode ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableUtTrendUnlockMode ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    <p className="text-[10px] text-gray-400 mt-1">Unlocks multiple execution signals during an active UT Bot trend after the initial crossover. Recommended for Wave Riding along Orderbook Walls.</p>
                                                </div>
                                            </div>
                                        )}

                                        {(form.enableUtTrendFilter || form.enableUtEntryTrigger || form.enableUtTrailingSl) && (
                                            <div className="grid grid-cols-2 gap-2 animate-fadeIn bg-black/40 p-2.5 rounded-lg border border-fuchsia-500/20">
                                                <div className="col-span-2">
                                                    <label className="text-[10px] font-bold text-fuchsia-400 uppercase mb-1 block">UT Timeframe</label>
                                                    <select
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-fuchsia-500 text-[13px] font-bold text-center"
                                                        value={form.utBotTimeframe}
                                                        onChange={(e) => handleFormChange('utBotTimeframe', e.target.value)}
                                                    >
                                                        <option value="1m">1 Minute</option>
                                                        <option value="3m">3 Minutes</option>
                                                        <option value="5m">5 Minutes</option>
                                                        <option value="15m">15 Minutes</option>
                                                        <option value="30m">30 Minutes</option>
                                                        <option value="1h">1 Hour</option>
                                                        <option value="4h">4 Hours</option>
                                                        <option value="1d">1 Day</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Sensitivity (Key)</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-fuchsia-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.utBotSensitivity}
                                                        onChange={(e) => handleFormChange('utBotSensitivity', parseFloat(e.target.value))}
                                                        min={0.1}
                                                        step={0.1}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">ATR Period</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-fuchsia-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.utBotAtrPeriod}
                                                        onChange={(e) => handleFormChange('utBotAtrPeriod', parseInt(e.target.value))}
                                                        min={1}
                                                        step={1}
                                                    />
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between bg-white/5 p-1.5 rounded-lg cursor-pointer hover:bg-white/10 transition-colors" onClick={() => handleFormChange('utBotUseHeikinAshi', !form.utBotUseHeikinAshi)}>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-wider">Use Heikin Ashi Candles</span>
                                                    <div className={`w-8 h-4 rounded-full p-0.5 flex items-center ${form.utBotUseHeikinAshi ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.utBotUseHeikinAshi ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {form.enableUtEntryTrigger && (
                                            <div className="mt-2.5 bg-black/40 border border-fuchsia-500/20 rounded-lg p-2.5 shadow-lg animate-fadeIn">
                                                <h5 className="text-[11px] font-black text-fuchsia-400 uppercase tracking-widest mb-2 border-b border-fuchsia-500/20 pb-1.5">Entry Fakeout Protection</h5>

                                                <div className="space-y-2.5">
                                                    <div className="flex items-center justify-between cursor-pointer group" onClick={() => handleFormChange('utBotCandleClose', !form.utBotCandleClose)}>
                                                        <div>
                                                            <span className="text-[10px] font-bold text-gray-200 uppercase block tracking-wider">Wait for Candle Close</span>
                                                            <span className="text-[9px] text-gray-500 block">Wait until timeframe candle fully prints</span>
                                                        </div>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 shrink-0 ${form.utBotCandleClose ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.utBotCandleClose ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>

                                                    {!form.utBotCandleClose && (
                                                        <div className="animate-fadeIn bg-black/20 p-2 rounded-lg border border-white/5">
                                                            <div className="flex justify-between items-center mb-1">
                                                                <span className="text-[10px] font-bold text-gray-300 uppercase">Sustain Validation</span>
                                                                <span className="text-[12px] font-mono font-bold text-fuchsia-400">{form.utBotValidationSecs}s</span>
                                                            </div>
                                                            <input type="range" min="0" max="300" step="5" className="w-full h-1.5 accent-fuchsia-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.utBotValidationSecs} onChange={(e) => handleFormChange('utBotValidationSecs', parseInt(e.target.value))} />
                                                            <span className="text-[9px] text-gray-500 block mt-1 leading-tight">Wait time before executing to ensure signal doesn't vanish. Set to 0 for instant execution.</span>
                                                        </div>
                                                    )}

                                                    <div className="flex items-center justify-between cursor-pointer group pt-2 border-t border-white/10" onClick={() => handleFormChange('utBotRetestSnipe', !form.utBotRetestSnipe)}>
                                                        <div>
                                                            <span className="text-[10px] font-bold text-gray-200 uppercase block tracking-wider flex items-center gap-1.5">
                                                                Retest Snipe Limit
                                                                <span className="bg-fuchsia-500/20 text-fuchsia-400 text-[9px] px-1 py-0.5 rounded">Pro</span>
                                                            </span>
                                                            <span className="text-[9px] text-gray-500 block">Place Limit order exactly at UT Support/Resistance</span>
                                                        </div>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 shrink-0 ${form.utBotRetestSnipe ? 'bg-fuchsia-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.utBotRetestSnipe ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* --- MODULAR SUPERTREND INTEGRATION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableSupertrendBot ? 'bg-sky-500/5 border-sky-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableSupertrendBot', !form.enableSupertrendBot)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableSupertrendBot ? 'bg-sky-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableSupertrendBot ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableSupertrendBot ? 'bg-sky-500/20 text-sky-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Supertrend (PineScript)</h4>
                                                <p className="text-[10px] text-gray-400">Trend following signals based on ATR</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableSupertrendBot && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="grid grid-cols-2 gap-2 mb-2.5">
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableSupertrendTrendFilter ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendTrendFilter', !form.enableSupertrendTrendFilter)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Trend Filter</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendTrendFilter ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableSupertrendEntryTrigger ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendEntryTrigger', !form.enableSupertrendEntryTrigger)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Entry Trigger</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendEntryTrigger ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${form.enableSupertrendTrailingSl ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendTrailingSl', !form.enableSupertrendTrailingSl)}>
                                                <p className="text-[11px] font-bold text-white uppercase">Dynamic Trailing SL</p>
                                                <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendTrailingSl ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]' : 'bg-gray-600'}`}></div>
                                            </div>
                                            <div className={`p-2 rounded-lg border cursor-pointer transition-all ${form.enableSupertrendExit ? 'bg-red-500/20 border-red-500/50 shadow-[0_0_15px_rgba(239,68,68,0.15)]' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendExit', !form.enableSupertrendExit)}>
                                                <div className="flex items-center justify-between">
                                                    <p className="text-[11px] font-bold text-white uppercase">Reversal Dual-Exit</p>
                                                    <div className={`w-2.5 h-2.5 rounded-full ${form.enableSupertrendExit ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.8)]' : 'bg-gray-600'}`}></div>
                                                </div>
                                                <p className="text-[9px] text-gray-400 mt-0.5 leading-tight">Fallback to Market if Post-Only Exit unfills in time.</p>
                                            </div>
                                        </div>

                                        {form.enableSupertrendExit && (
                                            <div className="mb-2.5 animate-fadeIn bg-red-500/5 p-2 rounded-lg border border-red-500/20">
                                                <div className="flex justify-between items-end mb-1">
                                                    <label className="text-[10px] font-bold text-red-400 uppercase tracking-wider flex justify-between w-full">
                                                        <span>Maker-to-Taker Exit Timeout</span>
                                                        <span className="text-[12px] font-mono text-white">{form.supertrendExitTimeout} Sec</span>
                                                    </label>
                                                </div>
                                                <input
                                                    type="range"
                                                    min="1"
                                                    max="60"
                                                    step="1"
                                                    className="w-full h-1.5 accent-red-500 bg-white/10 rounded-lg appearance-none cursor-pointer"
                                                    value={form.supertrendExitTimeout}
                                                    onChange={(e) => handleFormChange('supertrendExitTimeout', parseInt(e.target.value))}
                                                />
                                            </div>
                                        )}

                                        {form.enableSupertrendEntryTrigger && (
                                            <div className="mb-2.5 animate-fadeIn">
                                                <div className={`p-2 rounded-lg border cursor-pointer transition-all ${form.enableSupertrendTrendUnlockMode ? 'bg-sky-500/20 border-sky-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('enableSupertrendTrendUnlockMode', !form.enableSupertrendTrendUnlockMode)}>
                                                    <div className="flex items-center justify-between">
                                                        <p className="text-[11px] font-bold text-white uppercase flex items-center gap-1.5">
                                                            <svg className="w-3.5 h-3.5 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                                                            Trend Unlock Mode
                                                        </p>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableSupertrendTrendUnlockMode ? 'bg-sky-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableSupertrendTrendUnlockMode ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    <p className="text-[10px] text-gray-400 mt-1">Unlocks multiple execution signals during an active Supertrend trend after the initial crossover. Recommended for Wave Riding along Orderbook Walls.</p>
                                                </div>
                                            </div>
                                        )}

                                        {(form.enableSupertrendTrendFilter || form.enableSupertrendEntryTrigger || form.enableSupertrendTrailingSl) && (
                                            <div className="grid grid-cols-2 gap-2 animate-fadeIn bg-black/40 p-2.5 rounded-lg border border-sky-500/20">
                                                <div className="col-span-2">
                                                    <label className="text-[10px] font-bold text-sky-400 uppercase mb-1 block">Supertrend Timeframe</label>
                                                    <select
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-sky-500 text-[13px] font-bold text-center"
                                                        value={form.supertrendTimeframe}
                                                        onChange={(e) => handleFormChange('supertrendTimeframe', e.target.value)}
                                                    >
                                                        <option value="1m">1 Minute</option>
                                                        <option value="3m">3 Minutes</option>
                                                        <option value="5m">5 Minutes</option>
                                                        <option value="15m">15 Minutes</option>
                                                        <option value="30m">30 Minutes</option>
                                                        <option value="1h">1 Hour</option>
                                                        <option value="4h">4 Hours</option>
                                                        <option value="1d">1 Day</option>
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">ATR Period</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-sky-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.supertrendPeriod}
                                                        onChange={(e) => handleFormChange('supertrendPeriod', parseInt(e.target.value))}
                                                        min={1}
                                                        step={1}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">ATR Multiplier</label>
                                                    <input
                                                        type="number"
                                                        className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-sky-500 text-[13px] font-bold text-center font-mono"
                                                        value={form.supertrendMultiplier}
                                                        onChange={(e) => handleFormChange('supertrendMultiplier', parseFloat(e.target.value))}
                                                        min={0.1}
                                                        step={0.1}
                                                    />
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between bg-white/5 p-1.5 rounded-lg cursor-pointer hover:bg-white/10 transition-colors mt-1 border-t border-white/10" onClick={() => handleFormChange('supertrendCandleClose', !form.supertrendCandleClose)}>
                                                    <div>
                                                        <span className="text-[10px] font-black text-white uppercase tracking-wider block">Wait for Candle Close</span>
                                                        <span className="text-[9px] text-gray-500 block">Wait until timeframe candle fully prints</span>
                                                    </div>
                                                    <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.supertrendCandleClose ? 'bg-sky-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.supertrendCandleClose ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* --- SMART WICK S/R MODULE --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableWickSr ? 'bg-emerald-500/5 border-emerald-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableWickSr', !form.enableWickSr)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableWickSr ? 'bg-emerald-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableWickSr ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableWickSr ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/5 text-gray-500'}`}>
                                                <span className="text-[15px]">🔥</span>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Smart Support/Resistance</h4>
                                                <p className="text-[10px] text-gray-400">Institutional Wick Rejection Confluence</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {form.enableWickSr && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        {/* Modes Selection */}
                                        <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                                            {[
                                                { id: 'bounce', label: 'Bounce', color: 'text-emerald-400', border: 'border-emerald-500/50', bg: 'bg-emerald-500/20' },
                                                { id: 'breakout', label: 'Breakout', color: 'text-blue-400', border: 'border-blue-500/50', bg: 'bg-blue-500/20' },
                                                { id: 'sweep', label: 'Liq Sweep', color: 'text-orange-400', border: 'border-orange-500/50', bg: 'bg-orange-500/20' },
                                                { id: 'retest', label: 'Retest', color: 'text-cyan-400', border: 'border-cyan-500/50', bg: 'bg-cyan-500/20' }
                                            ].map(mode => {
                                                const isSelected = form.wickSrModes.includes(mode.id);
                                                return (
                                                    <div key={mode.id}
                                                        className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${isSelected ? `${mode.bg} ${mode.border}` : 'bg-black/20 border-white/10'}`}
                                                        onClick={() => {
                                                            const newModes = isSelected
                                                                ? form.wickSrModes.filter(m => m !== mode.id)
                                                                : [...form.wickSrModes, mode.id];
                                                            handleFormChange('wickSrModes', newModes.length ? newModes : ['bounce']);
                                                        }}
                                                    >
                                                        <p className="text-[10px] font-bold text-white uppercase">{mode.label}</p>
                                                        <div className={`w-2 h-2 rounded-full ${isSelected ? mode.color.replace('text-', 'bg-') + ' shadow-[0_0_10px_currentColor]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 animate-fadeIn bg-black/40 p-2.5 rounded-lg border border-emerald-500/20">
                                            <div className="col-span-2">
                                                <label className="text-[10px] font-bold text-emerald-400 uppercase mb-1 block">Calculation Timeframe</label>
                                                <select
                                                    className="w-full bg-[#0a101d] border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-emerald-500 text-[13px] font-bold text-center"
                                                    value={form.wickSrTimeframe}
                                                    onChange={(e) => handleFormChange('wickSrTimeframe', e.target.value)}
                                                >
                                                    <option value="1m">1 Minute</option>
                                                    <option value="5m">5 Minutes</option>
                                                    <option value="15m">15 Minutes (Strong)</option>
                                                    <option value="1h">1 Hour (Ultra)</option>
                                                    <option value="4h">4 Hours</option>
                                                    <option value="1d">1 Day</option>
                                                </select>
                                            </div>

                                            {form.wickSrModes.includes('sweep') && (
                                                <div className="col-span-2 bg-orange-500/5 p-2 rounded-lg border border-orange-500/20">
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-orange-400 uppercase">Sweep Fakeout Tolerance</label>
                                                        <span className="text-[12px] font-mono font-bold text-white">{form.wickSrSweepThreshold} Candles</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="1" max="10" step="1"
                                                        className="w-full h-1.5 accent-orange-500 bg-white/10 rounded-lg cursor-pointer appearance-none"
                                                        value={form.wickSrSweepThreshold}
                                                        onChange={(e) => handleFormChange('wickSrSweepThreshold', parseInt(e.target.value))}
                                                    />
                                                </div>
                                            )}

                                            <div className="col-span-2 grid grid-cols-2 gap-2 pt-1.5 border-t border-white/10">
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">LB</label>
                                                    <input type="number" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrLookback} onChange={(e) => handleFormChange('wickSrLookback', parseInt(e.target.value))} min={50} max={1000} step={10} />
                                                </div>
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">Min</label>
                                                    <input type="number" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrMinTouches} onChange={(e) => handleFormChange('wickSrMinTouches', parseInt(e.target.value) || 3)} min={2} max={50} step={1} />
                                                </div>
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">ATR P</label>
                                                    <input type="number" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrAtrPeriod} onChange={(e) => handleFormChange('wickSrAtrPeriod', parseInt(e.target.value))} min={1} step={1} />
                                                </div>
                                                <div className="bg-black/20 border border-white/10 rounded-lg p-1.5 flex items-center justify-between">
                                                    <label className="text-[10px] font-bold text-gray-400 uppercase">ATRx</label>
                                                    <input type="number" step="0.1" className="w-16 bg-transparent text-right text-white font-mono text-[13px] outline-none focus:text-emerald-400" value={form.wickSrAtrMultiplier} onChange={(e) => handleFormChange('wickSrAtrMultiplier', parseFloat(e.target.value))} min={0.1} />
                                                </div>
                                            </div>

                                            {/* OIB Confluence integration */}
                                            <div className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.enableWickSrOib ? 'bg-amber-500/10 border border-amber-500/30' : 'bg-white/5 border border-white/10'}`} onClick={() => handleFormChange('enableWickSrOib', !form.enableWickSrOib)}>
                                                <div>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-wider block text-amber-400">Orderbook Flow Confluence</span>
                                                    <span className="text-[9px] text-gray-500 block">Require OIB filter verification on entry</span>
                                                </div>
                                                <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableWickSrOib ? 'bg-amber-500' : 'bg-gray-700'}`}>
                                                    <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableWickSrOib ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                </div>
                                            </div>

                                            {/* Dynamic TP Level-to-Level */}
                                            <div className={`col-span-2 flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.enableDynamicWickTp ? 'bg-cyan-500/10 border border-cyan-500/30' : 'bg-white/5 border border-white/10'}`} onClick={() => handleFormChange('enableDynamicWickTp', !form.enableDynamicWickTp)}>
                                                <div>
                                                    <span className="text-[10px] font-black text-white uppercase tracking-wider block text-cyan-400">🎯 Dynamic TP (Level-to-Level)</span>
                                                    <span className="text-[9px] text-gray-500 block">Ignore fixed spread. Use next SR zone as TP target</span>
                                                </div>
                                                <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.enableDynamicWickTp ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                    <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableDynamicWickTp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                </div>
                                            </div>

                                            {/* Front-Run % input shown only when Dynamic TP is ON */}
                                            {form.enableDynamicWickTp && (
                                                <div className="col-span-2 flex items-center justify-between p-1.5 rounded-lg bg-cyan-500/5 border border-cyan-500/20">
                                                    <div>
                                                        <span className="text-[10px] font-black text-white uppercase tracking-wider block text-cyan-300">TP Front-Run %</span>
                                                        <span className="text-[9px] text-gray-500 block">Take profit this % before the zone (0 = exactly at zone)</span>
                                                    </div>
                                                    <input
                                                        type="number"
                                                        className="w-16 bg-[#000000] border border-cyan-500/30 rounded-lg p-1 text-cyan-300 outline-none focus:border-cyan-400 text-[13px] font-bold text-center font-mono"
                                                        value={form.dynamicTpFrontrunPct}
                                                        onChange={(e) => handleFormChange('dynamicTpFrontrunPct', parseFloat(e.target.value) || 0)}
                                                        min={0} max={5} step={0.05}
                                                        placeholder="0.0"
                                                    />
                                                </div>
                                            )}

                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Auto Trading Zone & Breakout/Breakdown Strategy Card */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableTradingZone ? 'bg-indigo-500/10 border-indigo-500/40' : 'bg-white/5 border-white/10 hover:border-indigo-500/30'}`}>
                                <div className="flex items-center justify-between" onClick={() => handleFormChange('enableTradingZone', !form.enableTradingZone)}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableTradingZone ? 'bg-indigo-500/20 text-indigo-400' : 'bg-white/5 text-gray-500'}`}>
                                            <span className="text-sm">🎯</span>
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-1.5">
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Auto Trading Zone &amp; Breakout</h4>
                                                <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">PRO</span>
                                            </div>
                                            <p className="text-[10px] text-gray-400">24/7 auto-trade Breakouts, Breakdowns &amp; Fakeout Traps</p>
                                        </div>
                                    </div>
                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 ${form.enableTradingZone ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableTradingZone ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                    </div>
                                </div>

                                {form.enableTradingZone && (
                                    <div className="mt-2.5 pt-2.5 border-t border-white/10 grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Timeframe</label>
                                            <select
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneTimeframe}
                                                onChange={(e) => handleFormChange('tradingZoneTimeframe', e.target.value)}
                                            >
                                                {['1m', '5m', '15m', '1h', '4h', '1d'].map((tf) => (
                                                    <option key={tf} value={tf}>{tf}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Sensitivity</label>
                                            <select
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-bold outline-none focus:border-indigo-400 capitalize"
                                                value={form.tradingZoneSensitivity}
                                                onChange={(e) => handleFormChange('tradingZoneSensitivity', e.target.value as 'tight' | 'balanced' | 'wide')}
                                            >
                                                <option value="tight">Tight</option>
                                                <option value="balanced">Balanced</option>
                                                <option value="wide">Wide</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Lookback Bars</label>
                                            <input
                                                type="number"
                                                min={20}
                                                max={500}
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-mono font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneLookback}
                                                onChange={(e) => handleFormChange('tradingZoneLookback', parseIntInput(e.target.value))}
                                                onBlur={() => handleFormChange('tradingZoneLookback', Math.max(20, Math.min(500, toSafeInt(form.tradingZoneLookback, 80))))}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">Min Confidence %</label>
                                            <input
                                                type="number"
                                                min={20}
                                                max={99}
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-mono font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneMinConfidence}
                                                onChange={(e) => handleFormChange('tradingZoneMinConfidence', parseIntInput(e.target.value))}
                                                onBlur={() => handleFormChange('tradingZoneMinConfidence', Math.max(20, Math.min(99, toSafeInt(form.tradingZoneMinConfidence, 62))))}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[9px] text-gray-400 uppercase font-bold block mb-1">ATR Corridor ×</label>
                                            <input
                                                type="number"
                                                min={0.15}
                                                max={2.0}
                                                step={0.05}
                                                className="w-full bg-[#000000] border border-white/15 rounded-lg p-1.5 text-white text-[11px] font-mono font-bold outline-none focus:border-indigo-400"
                                                value={form.tradingZoneAtrMultiplier}
                                                onChange={(e) => handleFormChange('tradingZoneAtrMultiplier', parseFloatInput(e.target.value))}
                                                onBlur={() => handleFormChange('tradingZoneAtrMultiplier', Math.max(0.15, Math.min(2.0, toSafeNumber(form.tradingZoneAtrMultiplier, 0.45))))}
                                            />
                                        </div>
                                        <div
                                            className={`flex items-center justify-between p-1.5 rounded-lg cursor-pointer transition-colors ${form.tradingZoneEnableFakeout ? 'bg-purple-500/15 border border-purple-500/35' : 'bg-white/5 border border-white/10'}`}
                                            onClick={() => handleFormChange('tradingZoneEnableFakeout', !form.tradingZoneEnableFakeout)}
                                        >
                                            <div>
                                                <span className="text-[9.5px] font-black text-purple-300 uppercase block">Fakeout Reversals</span>
                                                <span className="text-[8.5px] text-gray-400 block">Trade Bull/Bear Traps</span>
                                            </div>
                                            <div className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${form.tradingZoneEnableFakeout ? 'bg-purple-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.tradingZoneEnableFakeout ? 'translate-x-3' : 'translate-x-0'}`}></div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-yellow-500/30 transition-colors shadow-[0_4px_20px_rgba(0,0,0,0.2)]">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableDualEngine', !form.enableDualEngine); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableDualEngine ? 'bg-yellow-500/20 text-yellow-400' : 'bg-white/5 text-gray-500'}`}>
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                        </div>
                                        <div>
                                            <h4 className="text-[13px] font-black text-white uppercase tracking-wider">⚡ Dual Engine Command Center</h4>
                                            <p className="text-[10px] text-gray-400">Advanced multi-indicator confluence filters</p>
                                        </div>
                                    </div>
                                    <div className={`w-9 h-5 rounded-full p-0.5 flex items-center transition-colors duration-300 shrink-0 ${form.enableDualEngine ? 'bg-yellow-500 shadow-[0_0_15px_rgba(234,179,8,0.5)]' : 'bg-gray-700'}`}>
                                        <div className={`w-4 h-4 bg-white rounded-full transform transition-transform duration-300 ${form.enableDualEngine ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                    </div>
                                </div>

                                {form.enableDualEngine && (
                                    <div className="mt-2.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="flex justify-between items-center gap-1.5 mb-2.5">
                                            <div className="flex items-center gap-1 p-0.5 bg-black/20 rounded-lg border border-white/5 flex-1">
                                                {(['Classic', 'Hybrid', 'Legacy'] as const).map(mode => (
                                                    <button
                                                        key={mode}
                                                        onClick={() => handleFormChange('dualEngineMode', mode)}
                                                        className={`flex-1 py-1 text-[10px] font-bold uppercase rounded transition-all ${form.dualEngineMode === mode ? 'bg-yellow-500 text-black shadow-[0_0_10px_rgba(234,179,8,0.5)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                                                    >
                                                        {mode}
                                                    </button>
                                                ))}
                                            </div>
                                            <select
                                                value={form.dualEngineTimeframe}
                                                onChange={e => handleFormChange('dualEngineTimeframe', e.target.value)}
                                                className="bg-black/50 border border-white/10 text-yellow-500 font-mono text-[11px] rounded px-1.5 py-1 focus:border-yellow-500 outline-none w-16 text-center"
                                                title="Dual Engine Timeframe"
                                            >
                                                <option value="1s">1s</option>
                                                <option value="1m">1m</option>
                                                <option value="3m">3m</option>
                                                <option value="5m">5m</option>
                                                <option value="15m">15m</option>
                                                <option value="1h">1h</option>
                                            </select>
                                        </div>
                                        {form.dualEngineMode === 'Classic' ? (
                                            <>
                                                <div className="flex justify-between items-center mb-2 bg-yellow-500/10 border border-yellow-500/30 p-1.5 rounded-lg cursor-pointer" onClick={() => handleFormChange('dualEngineConfluenceMode', !form.dualEngineConfluenceMode)}>
                                                    <div>
                                                        <span className="text-[10px] font-bold text-yellow-500 uppercase block">Majority Vote Confluence</span>
                                                        <span className="text-[9px] text-gray-400">Trigger if min. required active filters align</span>
                                                    </div>
                                                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                        {form.dualEngineConfluenceMode && (
                                                            <input type="number" min="1" max="8" className="bg-black/50 text-center text-yellow-400 font-mono text-[11px] w-9 border border-yellow-500/30 rounded py-0.5 outline-none" value={form.dualEngineMinConfluence} onChange={(e) => handleFormChange('dualEngineMinConfluence', parseIntInput(e.target.value))} title="Min Confluence Count" />
                                                        )}
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 ${form.dualEngineConfluenceMode ? 'bg-yellow-500' : 'bg-gray-700'}`} onClick={() => handleFormChange('dualEngineConfluenceMode', !form.dualEngineConfluenceMode)}>
                                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform duration-200 ${form.dualEngineConfluenceMode ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineEmaFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineEmaFilter', !form.dualEngineEmaFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">SMA 100</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineEmaFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineTripleEmaFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineTripleEmaFilter', !form.dualEngineTripleEmaFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Triple EMA</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineTripleEmaFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineRsiFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineRsiFilter', !form.dualEngineRsiFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">RSI Mom</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineRsiFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineMacdFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineMacdFilter', !form.dualEngineMacdFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">MACD Cross</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineMacdFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineAdxFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineAdxFilter', !form.dualEngineAdxFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">ADX Trend</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineAdxFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineVolFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineVolFilter', !form.dualEngineVolFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Volume</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineVolFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineSqueezeFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineSqueezeFilter', !form.dualEngineSqueezeFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Squeeze</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineSqueezeFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                    <div className={`p-1.5 rounded-lg border cursor-pointer transition-all flex flex-col items-center justify-center gap-1 ${form.dualEngineCandleFilter ? 'bg-yellow-500/20 border-yellow-500/50' : 'bg-black/20 border-white/10'}`} onClick={() => handleFormChange('dualEngineCandleFilter', !form.dualEngineCandleFilter)}>
                                                        <p className="text-[10px] font-bold text-white uppercase text-center whitespace-nowrap">Candles</p>
                                                        <div className={`w-2 h-2 rounded-full ${form.dualEngineCandleFilter ? 'bg-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.8)]' : 'bg-gray-600'}`}></div>
                                                    </div>
                                                </div>

                                                {/* Settings Parameters Panel */}
                                                <div className="space-y-1.5 bg-black/30 p-2.5 rounded-lg border border-white/5">
                                                    {form.dualEngineEmaFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">EMA Length</span>
                                                            <input type="number" className="bg-transparent text-right text-yellow-400 font-mono text-[13px] w-14 outline-none" value={form.dualEngineEmaLength} onChange={(e) => handleFormChange('dualEngineEmaLength', parseIntInput(e.target.value))} />
                                                        </div>
                                                    )}
                                                    {form.dualEngineRsiFilter && (
                                                        <div className="flex gap-1.5">
                                                            <div className="flex-1 flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2 border border-yellow-500/10">
                                                                <span className="text-[10px] font-bold text-gray-300 uppercase">RSI Len</span>
                                                                <input type="number" className="bg-transparent text-right text-yellow-400 font-mono text-[13px] w-10 outline-none" value={form.dualEngineRsiLength} onChange={(e) => handleFormChange('dualEngineRsiLength', parseIntInput(e.target.value))} />
                                                            </div>
                                                            <div className="flex-1 flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2 border border-yellow-500/10">
                                                                <span className="text-[10px] font-bold text-gray-300 uppercase">OB/OS</span>
                                                                <div className="flex items-center gap-1">
                                                                    <input type="number" className="bg-transparent text-right text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineRsiOb} onChange={(e) => handleFormChange('dualEngineRsiOb', parseIntInput(e.target.value))} />
                                                                    <span className="text-gray-500 text-[10px]">/</span>
                                                                    <input type="number" className="bg-transparent text-left text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineRsiOs} onChange={(e) => handleFormChange('dualEngineRsiOs', parseIntInput(e.target.value))} />
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineMacdFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">MACD Fast / Slow / Signal</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineMacdFast} onChange={(e) => handleFormChange('dualEngineMacdFast', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineMacdSlow} onChange={(e) => handleFormChange('dualEngineMacdSlow', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineMacdSignal} onChange={(e) => handleFormChange('dualEngineMacdSignal', parseIntInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineSqueezeFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">Squeeze Len / BB / KC</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineSqueezeLength} onChange={(e) => handleFormChange('dualEngineSqueezeLength', parseIntInput(e.target.value))} />
                                                                <input type="number" step="0.1" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-9 outline-none" value={form.dualEngineSqueezeBbMult} onChange={(e) => handleFormChange('dualEngineSqueezeBbMult', parseFloatInput(e.target.value))} />
                                                                <input type="number" step="0.1" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-9 outline-none" value={form.dualEngineSqueezeKcMult} onChange={(e) => handleFormChange('dualEngineSqueezeKcMult', parseFloatInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineTripleEmaFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">Fast / Med / Slow</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineEmaFast} onChange={(e) => handleFormChange('dualEngineEmaFast', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineEmaMed} onChange={(e) => handleFormChange('dualEngineEmaMed', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineEmaSlow} onChange={(e) => handleFormChange('dualEngineEmaSlow', parseIntInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineAdxFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">ADX Length / Threshold</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineAdxLength} onChange={(e) => handleFormChange('dualEngineAdxLength', parseIntInput(e.target.value))} />
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineAdxThreshold} onChange={(e) => handleFormChange('dualEngineAdxThreshold', parseIntInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {form.dualEngineVolFilter && (
                                                        <div className="flex justify-between items-center bg-white/5 rounded-lg p-1.5 px-2.5 border border-yellow-500/10">
                                                            <span className="text-[10px] font-bold text-gray-300 uppercase">Vol Length / Multiplier</span>
                                                            <div className="flex items-center gap-1.5">
                                                                <input type="number" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-7 outline-none" value={form.dualEngineVolLength} onChange={(e) => handleFormChange('dualEngineVolLength', parseIntInput(e.target.value))} />
                                                                <input type="number" step="0.1" className="bg-transparent text-center text-yellow-400 font-mono text-[13px] w-9 outline-none" value={form.dualEngineVolMultiplier} onChange={(e) => handleFormChange('dualEngineVolMultiplier', parseFloatInput(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    )}
                                                    {!form.dualEngineEmaFilter && !form.dualEngineTripleEmaFilter && !form.dualEngineRsiFilter && !form.dualEngineMacdFilter && !form.dualEngineAdxFilter && !form.dualEngineVolFilter && !form.dualEngineSqueezeFilter && (
                                                        <p className="text-center text-[10px] text-gray-500 uppercase">Enable filters to see parameters</p>
                                                    )}
                                                </div>
                                            </>
                                        ) : (
                                            <div className="bg-cyan-500/10 border border-cyan-500/20 p-2.5 rounded-lg flex items-start gap-2 mt-1.5 shadow-[0_0_15px_rgba(6,182,212,0.15)] animate-fadeIn">
                                                <span className="text-cyan-400 text-[15px] leading-none mt-0.5">🧠</span>
                                                <div>
                                                    <h4 className="text-cyan-300 text-[10px] font-bold uppercase tracking-wider mb-0.5">Macro Brain Active</h4>
                                                    <p className="text-[10px] text-cyan-200/80 leading-relaxed">
                                                        Bot will ignore Classic inputs and automatically score <strong>OBV, Market Structure, Momentum, and HTF trends</strong>. It strictly takes entries when the Overall Insight Score hits <strong>+4 or -4</strong>.
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'risk' && (
                        <div className="animate-fadeIn space-y-2.5">

                            {form.mlExecutionMode === 'advanced' && (
                                <div className="bg-purple-500/10 border border-purple-500/30 rounded-lg p-3 flex flex-col items-center justify-center text-center space-y-1.5 mb-1 shadow-[0_0_20px_rgba(168,85,247,0.1)]">
                                    <div className="text-2xl animate-bounce">🤖</div>
                                    <h3 className="text-purple-400 font-black tracking-widest uppercase text-[13px]">AI Auto-Pilot Active</h3>
                                    <p className="text-[11px] text-gray-400 max-w-sm leading-relaxed">
                                        The <b>Advanced ML Engine</b> is controlling your Initial SL and Final TP based on L2 order flow. Conflicting manual options below are disabled.
                                    </p>
                                </div>
                            )}
                            
                            {/* ADVANCED RISK MANAGER (AUTO-STOP LIMITS) */}
                            <AdvancedRiskManager form={form} setForm={setForm} quoteAsset={cleanQuoteAsset} />

                            {/* --- RISK SL ORDER TYPE --- */}
                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 flex gap-2 items-center shadow-[0_4px_20px_rgba(0,0,0,0.1)]">
                                <div className="flex-1 space-y-0.5 min-w-0">
                                    <label className="text-[10px] text-gray-400 font-bold uppercase block">Risk Exit Execution Type (SL, TSL, Breakeven)</label>
                                    <p className="text-[9px] text-gray-500 leading-tight">How should stop losses execute? Note: Market is safest.</p>
                                </div>
                                <select
                                    className="w-[155px] shrink-0 bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-brand-primary text-[12px] font-bold"
                                    value={form.slOrderType}
                                    onChange={(e) => handleFormChange('slOrderType', e.target.value)}
                                >
                                    <option className="bg-[#070b14]" value="market">Market (Safest)</option>
                                    <option className="bg-[#070b14]" value="stop_limit">Stop-Limit (Slippage Bound)</option>
                                    <option className="bg-[#070b14]" value="soft_limit">Soft Limit (Maker Try)</option>
                                    <option className="bg-[#070b14]" value="limit">Limit (Strict Maker)</option>
                                    <option className="bg-[#070b14]" value="smart_chase">Smart Chase Limit</option>
                                </select>
                            </div>

                            {/* --- SMART CHASE OPTIONS --- */}
                            {form.slOrderType === 'smart_chase' && (
                                <div className="bg-brand-primary/5 border border-brand-primary/20 rounded-lg p-2.5 flex gap-2 items-center animate-fadeIn shadow-[0_4px_20px_rgba(0,0,0,0.1)]">
                                    <div className="flex-1 space-y-0.5 min-w-0">
                                        <div className="flex justify-between items-end mb-0.5">
                                            <label className="text-[10px] text-brand-primary font-bold uppercase">Max Chase Deviation (%)</label>
                                            <span className="text-[12px] font-mono font-bold text-brand-primary">{form.smartChaseDeviationPct}%</span>
                                        </div>
                                        <input type="range" min="0.1" max="5.0" step="0.1" className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-brand-primary bg-white/10" value={form.smartChaseDeviationPct} onChange={(e) => handleFormChange('smartChaseDeviationPct', parseFloat(e.target.value))} />
                                        <p className="text-[9px] text-gray-500 mt-0.5 leading-tight">Circuit breaker limit.</p>
                                    </div>
                                    <div className="w-[60px] space-y-0.5 shrink-0">
                                        <label className="text-[10px] text-brand-primary font-bold uppercase block text-center" title="Max number of retries before forcing a market sweep. Set to 0 for infinite retries.">Retries</label>
                                        <input type="number" step="1" min="0" max="999" className="w-full bg-black/40 border border-brand-primary/30 rounded-lg p-1.5 text-brand-primary text-center outline-none focus:border-brand-primary text-[13px] font-mono" value={form.smartChaseMaxAttempts} onChange={(e) => handleFormChange('smartChaseMaxAttempts', parseInt(e.target.value))} />
                                        <p className="text-[9px] text-gray-500 text-center">0 = Inf</p>
                                    </div>
                                    <div className="w-[68px] space-y-0.5 shrink-0">
                                        <label className="text-[10px] text-brand-primary font-bold uppercase block text-center">Delay (ms)</label>
                                        <input type="number" step="100" min="200" max="2000" className="w-full bg-black/40 border border-brand-primary/30 rounded-lg p-1.5 text-brand-primary text-center outline-none focus:border-brand-primary text-[13px] font-mono" value={form.smartChaseDelayMs} onChange={(e) => handleFormChange('smartChaseDelayMs', parseInt(e.target.value))} />
                                        <p className="text-[9px] text-gray-500 text-center">Throttle</p>
                                    </div>
                                </div>
                            )}

                            {/* --- FUTURES SPECIFIC RISK SETTINGS --- */}
                            {tradingMode === 'futures' && (
                                <div className="bg-orange-500/10 border border-orange-500/20 rounded-lg p-2.5 space-y-2.5">
                                    <div className="flex items-center justify-between cursor-pointer" onClick={() => handleFormChange('reduceOnly', !form.reduceOnly)}>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.reduceOnly ? 'bg-orange-500' : 'bg-gray-700'}`}>
                                                <div className={`w-3 h-3 bg-white rounded-full transform transition-transform duration-200 ${form.reduceOnly ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                            </div>
                                            <div>
                                                <span className="text-[12px] font-black text-orange-400 uppercase block">Reduce-Only Orders</span>
                                                <span className="text-[9.5px] text-gray-400">Prevents SL/TP from opening reverse positions</span>
                                            </div>
                                        </div>
                                    </div>

                                    <div>
                                        <div className="flex justify-between items-end mb-1">
                                            <label className="text-[10px] font-bold text-orange-400/80 uppercase">Liquidation Distance Safety (%)</label>
                                            <span className="text-[12px] font-mono font-bold text-orange-400">{form.liquidationSafetyPct}%</span>
                                        </div>
                                        <input type="range" min="1.0" max="20.0" step="0.5" className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-orange-500 bg-white/10" value={form.liquidationSafetyPct} onChange={(e) => handleFormChange('liquidationSafetyPct', parseFloat(e.target.value))} />
                                        <p className="text-[9.5px] text-gray-500 mt-1">Bot will not enter if liquidation price is closer than this percentage.</p>
                                    </div>
                                </div>
                            )}

                            {/* --- NATIVE BINANCE OTO/OTOCO TOGGLE (SPOT ONLY) --- */}
                            {tradingMode === 'spot' && (form.exchange === 'binance' || exchange === 'binance') && (
                                <div className={`flex justify-between items-center bg-brand-primary/10 p-2 rounded-lg border border-brand-primary/30 transition-all ${
                                    (form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl)
                                        ? 'opacity-40 pointer-events-none'
                                        : ''
                                }`}>
                                    <div className="flex flex-col pr-2">
                                        <div className="flex items-center gap-1 flex-wrap">
                                            <span className="text-[12px] font-bold text-brand-primary flex items-center gap-1">
                                                ⚡ Use Native Binance OTO/OTOCO (Spot)
                                            </span>
                                            {form.useNativeOtoco && !(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl) && (
                                                <span className="text-[9px] font-mono px-1 py-0.2 bg-brand-primary/20 text-brand-primary rounded border border-brand-primary/40">
                                                    EXCHANGE ATOMIC
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-[10px] text-gray-400 mt-0.5 leading-tight">
                                            {(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl)
                                                ? '⚠️ Auto-disabled: Trailing SL / ATR SL is active (Binance requires fixed TP/SL targets)'
                                                : 'Places atomic bracket directly on Binance matching engine. 100% server-crash proof.'}
                                        </span>
                                    </div>
                                    <div
                                        className={`relative w-8 h-4 rounded-full transition-colors cursor-pointer flex-shrink-0 ${form.useNativeOtoco && !(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl) ? 'bg-brand-primary' : 'bg-gray-700'}`}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleFormChange('useNativeOtoco', !form.useNativeOtoco);
                                        }}
                                    >
                                        <div
                                            className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-transform ${form.useNativeOtoco && !(form.enableTsl || form.atrEnabled || form.enableUtTrailingSl || form.enableSupertrendTrailingSl) ? 'translate-x-4' : 'translate-x-0'}`}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                                <div className={`bg-white/5 border border-white/10 rounded-lg p-2 flex flex-col justify-center shadow-[0_4px_20px_rgba(0,0,0,0.1)] ${form.mlExecutionMode === 'advanced' ? 'opacity-30 pointer-events-none select-none grayscale' : ''}`}>
                                    <div className="flex items-center justify-between mb-1.5 cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableRiskSl', !form.enableRiskSl); }}>
                                        <label className="text-[10px] font-bold text-gray-400 uppercase">Initial Stop-Loss</label>
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableRiskSl ? 'bg-brand-primary' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableRiskSl ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                    </div>
                                    {form.enableRiskSl ? (
                                        <div className="-mx-2 -mb-2 pt-1">
                                            <DualInput
                                                label="Risk Distance"
                                                valuePct={form.risk}
                                                onChangePct={(v: number) => handleFormChange('risk', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="stop_loss"
                                                precision={displayDigits}
                                            />
                                            {form.risk === 0 && (
                                                <div className="mx-2 mt-2 mb-2 p-2 bg-red-500/10 border border-red-500/30 rounded-lg">
                                                    <div className="flex items-center justify-between cursor-pointer gap-1" onClick={(e) => { e.stopPropagation(); handleFormChange('enableZeroTolerance', !form.enableZeroTolerance); }}>
                                                        <div>
                                                            <p className="text-[10px] font-bold text-red-400 uppercase flex items-center gap-1">
                                                                Zero Tolerance Breakeven
                                                            </p>
                                                            <p className="text-[9px] text-gray-400 leading-tight mt-0.5">Cancel TP & exit instantly at breakeven if price rejects.</p>
                                                        </div>
                                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableZeroTolerance ? 'bg-red-500' : 'bg-gray-700'}`}>
                                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableZeroTolerance ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                        </div>
                                                    </div>
                                                    {form.enableZeroTolerance && (
                                                        <div className="mt-1.5 pt-1.5 border-t border-red-500/20">
                                                            <div className="flex justify-between items-end mb-1">
                                                                <label className="text-[9px] text-gray-400">Tolerance Buffer (Ticks)</label>
                                                                <span className="text-[10px] font-mono text-red-400">{form.zeroToleranceTicks}</span>
                                                            </div>
                                                            <input type="range" min="0" max="20" step="1" className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-red-500 bg-white/10" value={form.zeroToleranceTicks} onChange={(e) => handleFormChange('zeroToleranceTicks', parseInt(e.target.value) || 0)} />
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="text-[11px] text-gray-500 text-center py-2 font-mono">Disabled</div>
                                    )}
                                </div>

                                <div className="bg-white/5 border border-white/10 rounded-lg p-2 flex flex-col justify-center shadow-[0_4px_20px_rgba(0,0,0,0.1)]">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="text-[10px] font-bold text-gray-400 uppercase">Trailing SL</label>
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center cursor-pointer shrink-0 ${form.enableTsl ? 'bg-brand-primary' : 'bg-gray-700'}`}
                                            onClick={(e) => { e.stopPropagation(); handleFormChange('enableTsl', !form.enableTsl); }}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableTsl ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                    </div>
                                    {form.enableTsl ? (
                                        <div className="space-y-2">
                                            <div>
                                                <label className="text-[9.5px] text-gray-500 uppercase tracking-tighter mb-0.5 block">Trail Step Distance (%)</label>
                                                <input type="number" step="0.1" className="w-full bg-black/40 border border-white/10 rounded-lg p-1 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px]" value={form.tsl} onChange={(e) => handleFormChange('tsl', parseFloat(e.target.value))} />
                                            </div>
                                            <DualInput
                                                label="Start At Profit"
                                                valuePct={form.tslActivationPct}
                                                onChangePct={(v: number) => handleFormChange('tslActivationPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                        </div>
                                    ) : (
                                        <div className="text-[11px] text-gray-500 text-center py-2 font-mono">Disabled</div>
                                    )}
                                </div>
                            </div>

                            {/* --- NEW: AUTO-FIBO TARGET TP --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableAutoFiboTp ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-white/5 border-white/10 hover:border-white/30'} ${form.mlExecutionMode === 'advanced' ? 'opacity-30 pointer-events-none select-none grayscale' : ''}`} onClick={() => handleFormChange('enableAutoFiboTp', !form.enableAutoFiboTp)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center transition-colors duration-200 shrink-0 ${form.enableAutoFiboTp ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableAutoFiboTp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${form.enableAutoFiboTp ? 'bg-indigo-500/20 text-indigo-400' : 'bg-white/5 text-gray-500'}`}>
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[13px] font-black text-white uppercase tracking-wider">Auto-Fibo Max TP</h4>
                                                <p className="text-[10px] text-gray-400 leading-tight">Dynamically scale Stop-Loss & calculate Final Target based on Fibonacci Extensions.</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                {form.enableAutoFiboTp && (
                                    <div onClick={(e) => e.stopPropagation()} className="mt-2 pt-2 border-t border-indigo-500/20 grid grid-cols-3 gap-2">
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Timeframe</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 font-mono text-[13px]"
                                                value={form.autoFiboTimeframe}
                                                onChange={(e) => handleFormChange('autoFiboTimeframe', e.target.value)}
                                            >
                                                <option value="1m">1m</option>
                                                <option value="3m">3m</option>
                                                <option value="5m">5m</option>
                                                <option value="15m">15m</option>
                                                <option value="1h">1h</option>
                                                <option value="4h">4h</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Lookback</label>
                                            <input
                                                type="number"
                                                min="10"
                                                max="150"
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 font-mono text-[13px] text-center"
                                                value={form.autoFiboLookback}
                                                onChange={(e) => handleFormChange('autoFiboLookback', parseInt(e.target.value) || 30)}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Extension Level</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 font-mono text-[13px]"
                                                value={form.autoFiboTargetLevel}
                                                onChange={(e) => handleFormChange('autoFiboTargetLevel', parseFloat(e.target.value))}
                                            >
                                                {/* Retracement / Pullback Targets */}
                                                <option value={0.236}>0.236x (Shallow Pullback)</option>
                                                <option value={0.382}>0.382x (Healthy Pullback)</option>
                                                <option value={0.500}>0.500x (Fair Value / 50%)</option>
                                                <option value={0.618}>0.618x (Golden Pocket Zone)</option>
                                                <option value={0.786}>0.786x (Deep Reversal Zone)</option>

                                                {/* Extension Targets */}
                                                <option value={1.000}>1.000x (Measured Move / High)</option>
                                                <option value={1.272}>1.272x (Conservative Extension)</option>
                                                <option value={1.618}>1.618x (Golden Extension)</option>
                                                <option value={2.000}>2.000x (Double Swing)</option>
                                                <option value={2.618}>2.618x (Aggressive Blow-off)</option>
                                                <option value={3.618}>3.618x (Extreme Trend)</option>
                                                <option value={4.236}>4.236x (Maximum Target)</option>
                                            </select>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-brand-primary/30 transition-colors">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enablePartialTp', !form.enablePartialTp); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enablePartialTp ? 'bg-brand-primary' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enablePartialTp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div>
                                            <span className="text-[13px] font-black text-white uppercase block">Scale-Out (Partial TP)</span>
                                        </div>
                                    </div>
                                </div>
                                {form.enablePartialTp && (
                                    <div className="mt-2 flex gap-2 items-stretch animate-fadeIn p-2 bg-black/20 rounded-lg border border-white/5">
                                        <div className="flex-[1.5]">
                                            <DualInput
                                                label="Scale-Out Trigger"
                                                valuePct={form.partialTpTriggerPct}
                                                onChangePct={(v: number) => handleFormChange('partialTpTriggerPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                        </div>
                                        <div className="w-[115px] flex flex-col justify-center bg-white/5 border border-white/10 rounded-lg p-2 shadow-[0_4px_20px_rgba(0,0,0,0.1)] shrink-0">
                                            <label className="text-[10px] font-bold text-gray-500 uppercase mb-1 block">Sell Amount (%)</label>
                                            <input type="number" step="1" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-brand-primary text-center font-mono text-[13px] transition-all" value={form.partialTp} onChange={(e) => handleFormChange('partialTp', parseFloat(e.target.value))} />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* --- NEW: BREAKEVEN SL SECTION --- */}
                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-emerald-500/30 transition-colors">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableBreakevenSl', !form.enableBreakevenSl); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableBreakevenSl ? 'bg-emerald-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableBreakevenSl ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div>
                                            <span className="text-[13px] font-black text-white uppercase block">Risk-Free (SL to Breakeven)</span>
                                            <span className="text-[9.5px] text-gray-500 uppercase block">Moves Stop-Loss based on Profit Target</span>
                                        </div>
                                    </div>
                                </div>
                                {form.enableBreakevenSl && (
                                    <>
                                        <div className="mt-2 grid grid-cols-2 gap-2 items-center animate-fadeIn p-2 bg-black/20 rounded-lg border border-white/5">
                                            <DualInput
                                                label="Breakeven Trigger"
                                                valuePct={form.breakevenTriggerPct}
                                                onChangePct={(v: number) => handleFormChange('breakevenTriggerPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                            <DualInput
                                                label="Breakeven Target SL"
                                                valuePct={form.breakevenTargetPct}
                                                onChangePct={(v: number) => handleFormChange('breakevenTargetPct', v)}
                                                currentPrice={currentPrice}
                                                direction={tradeDirection}
                                                mode="take_profit"
                                                precision={displayDigits}
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'advanced' && (
                        <div className="animate-fadeIn space-y-2.5">
                            <div className="bg-white/5 border border-white/10 rounded-lg p-2.5 hover:border-cyan-500/30 transition-colors shadow-[0_4px_20px_rgba(0,0,0,0.2)]">
                                <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableMicroScalp', !form.enableMicroScalp); }}>
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 flex items-center shrink-0 ${form.enableMicroScalp ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full transform transition-transform ${form.enableMicroScalp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <div>
                                            <span className="text-[13px] font-black text-white uppercase tracking-wider flex items-center gap-1.5">Micro-Scalp / Quick Bounce</span>
                                        </div>
                                    </div>
                                </div>
                                {form.enableMicroScalp && (
                                    <div className="mt-2 p-2 bg-black/20 rounded-lg border border-white/5 space-y-2">
                                        <div className="flex gap-2 items-center">
                                            <div className="flex-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Static Target (Ticks)</label>
                                                <input type="number" disabled={form.enableDynamicAtrScalp} className={`w-full border rounded-lg p-1.5 text-center text-[13px] font-mono transition-all outline-none ${form.enableDynamicAtrScalp ? 'bg-black/20 border-white/5 text-gray-600' : 'bg-black/40 border-white/10 text-white focus:border-cyan-500'}`} value={form.microScalpProfitTicks} onChange={(e) => handleFormChange('microScalpProfitTicks', parseInt(e.target.value))} />
                                            </div>
                                            <div className="flex-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Min Wall Size ($)</label>
                                                <input type="number" step="10000" min="10000" className="w-full border rounded-lg p-1.5 text-center text-[13px] font-mono transition-all outline-none bg-black/40 border-white/10 text-white focus:border-cyan-500" value={form.microScalpMinWall} onChange={(e) => handleFormChange('microScalpMinWall', parseInt(e.target.value))} />
                                            </div>
                                        </div>

                                        <div className={`p-2 rounded-lg border transition-all ${form.enableDynamicAtrScalp ? 'bg-cyan-500/10 border-cyan-500/50' : 'bg-black/40 border-white/5 hover:border-white/20'}`}>
                                            <div className="flex items-center justify-between cursor-pointer" onClick={(e) => { e.stopPropagation(); handleFormChange('enableDynamicAtrScalp', !form.enableDynamicAtrScalp); }}>
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableDynamicAtrScalp ? 'bg-cyan-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableDynamicAtrScalp ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Dynamic ATR Targeting
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableDynamicAtrScalp && (
                                                <div className="mt-2 animate-fadeIn border-t border-white/5 pt-2 !cursor-auto" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Take-Profit Range (ATR Multiplier)</label>
                                                        <span className="text-[12px] font-mono font-bold text-cyan-400">{form.microScalpAtrMultiplier}x</span>
                                                    </div>
                                                    <input type="range" min="0.1" max="3.0" step="0.1" className="w-full h-1.5 accent-cyan-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.microScalpAtrMultiplier} onChange={(e) => handleFormChange('microScalpAtrMultiplier', parseFloat(e.target.value))} />
                                                    <p className="text-[9px] text-gray-500 mt-1 italic leading-tight">
                                                        <strong className="text-cyan-500 drop-shadow-[0_0_5px_rgba(6,182,212,0.8)] uppercase">Overrides Ticks!</strong> Target profit dynamically expands or shrinks based on {form.microScalpAtrMultiplier}x of rolling market volatility.
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <InputField label="Spoof Detect Time (Seconds)" value={form.spoofTime} onChange={(v: number | '') => setForm({ ...form, spoofTime: v === '' || Number.isNaN(Number(v)) ? 0 : Number(v) })} step={0.5} />

                                {/* TA Snapshot Configuration */}
                                <div className="bg-black/20 border border-white/5 rounded-lg p-2">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="text-[11px] font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1">
                                            <span className="text-blue-400">📸</span> TA Snapshot
                                        </label>
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 ${form.enableTaSnapshot ? 'bg-blue-500' : 'bg-gray-700'}`} onClick={() => setForm({ ...form, enableTaSnapshot: !form.enableTaSnapshot })}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableTaSnapshot ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                    </div>
                                    {form.enableTaSnapshot && (
                                        <div className="animate-fadeIn">
                                            <label className="text-[10px] font-bold text-gray-500 uppercase mb-0.5 block">Chart Timeframe</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-[13px] focus:outline-none focus:border-blue-500/50"
                                                value={form.taSnapshotTimeframe}
                                                onChange={(e) => setForm({ ...form, taSnapshotTimeframe: e.target.value })}
                                            >
                                                <option value="1m">1m</option>
                                                <option value="3m">3m</option>
                                                <option value="5m">5m</option>
                                                <option value="15m">15m</option>
                                                <option value="1h">1h</option>
                                                <option value="4h">4h</option>
                                                <option value="1d">1d</option>
                                            </select>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* --- BTC CORRELATION FILTER SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableBtcCorrelation ? 'bg-orange-500/5 border-orange-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableBtcCorrelation', !form.enableBtcCorrelation)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableBtcCorrelation ? 'bg-orange-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableBtcCorrelation ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">BTC Correlation Anti-Fakeout</span>
                                    </div>
                                </div>
                                {form.enableBtcCorrelation && (
                                    <div className="mt-2 pl-0.5 grid grid-cols-2 gap-2 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="col-span-2">
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Correlation Threshold (Pearson)</label>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0.1" max="1.0" step="0.1" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-orange-500" value={form.btcCorrelationThreshold} onChange={(e) => handleFormChange('btcCorrelationThreshold', parseFloat(e.target.value))} />
                                                <input type="number" step="0.1" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.btcCorrelationThreshold} onChange={(e) => handleFormChange('btcCorrelationThreshold', parseFloat(e.target.value))} />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Time Window (Mins)</label>
                                            <input type="number" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.btcTimeWindow} onChange={(e) => handleFormChange('btcTimeWindow', parseInt(e.target.value))} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Min BTC Move (%)</label>
                                            <input type="number" step="0.05" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.btcMinMovePct} onChange={(e) => handleFormChange('btcMinMovePct', parseFloat(e.target.value))} />
                                        </div>
                                        <p className="col-span-2 text-[9.5px] text-gray-500 italic">Only enter trades if BTC aligns with the target asset's direction and has moved the minimum %.</p>
                                    </div>
                                )}
                            </div>

                            {/* --- ADAPTIVE TREND FILTER SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.enableTrendFilter ? 'bg-indigo-500/5 border-indigo-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('enableTrendFilter', !form.enableTrendFilter)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.enableTrendFilter ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.enableTrendFilter ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">Adaptive Trend Filter</span>
                                    </div>
                                </div>
                                {form.enableTrendFilter && (
                                    <div className="mt-2 pl-0.5 grid grid-cols-2 gap-2 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div className="col-span-2 grid grid-cols-2 gap-1.5 bg-black/40 p-1 rounded-lg border border-white/10">
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('trendFilterMode', 'auto')}
                                                className={`py-1 px-2 rounded-md text-[11px] font-bold transition-all cursor-pointer ${form.trendFilterMode === 'auto' ? 'bg-indigo-500 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                                            >
                                                ⚡ Auto Adaptive
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('trendFilterMode', 'fixed')}
                                                className={`py-1 px-2 rounded-md text-[11px] font-bold transition-all cursor-pointer ${form.trendFilterMode === 'fixed' ? 'bg-indigo-500 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                                            >
                                                📏 Fixed Period
                                            </button>
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">
                                                {form.trendFilterMode === 'auto' ? 'Max Lookback' : 'Lookback Period'}
                                            </label>
                                            <input
                                                type="number"
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 text-[13px] font-bold text-center font-mono"
                                                value={form.trendFilterLookback}
                                                onChange={(e) => handleFormChange('trendFilterLookback', parseInt(e.target.value))}
                                                min={20}
                                                max={2000}
                                                step={10}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Min. Confidence</label>
                                            <select
                                                className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white outline-none focus:border-indigo-500 text-[13px] font-bold"
                                                value={form.trendFilterThreshold}
                                                onChange={(e) => handleFormChange('trendFilterThreshold', e.target.value)}
                                            >
                                                <option className="bg-[#070b14]" value="Moderate">Moderate (0.7+)</option>
                                                <option className="bg-[#070b14]" value="Moderately Strong">Moderately Strong (0.8+)</option>
                                                <option className="bg-[#070b14]" value="Mostly Strong">Mostly Strong (0.9+)</option>
                                                <option className="bg-[#070b14]" value="Strong">Strong (0.92+)</option>
                                                <option className="bg-[#070b14]" value="Very Strong">Very Strong (0.94+)</option>
                                                <option className="bg-[#070b14]" value="Exceptionally Strong">Exceptionally Strong (0.96+)</option>
                                                <option className="bg-[#070b14]" value="Ultra Strong">Ultra Strong (0.98+)</option>
                                            </select>
                                        </div>
                                        <div className="col-span-2">
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Deviation Threshold</label>
                                            <div className="flex gap-2 items-center">
                                                <input type="range" min="0.1" max="5.0" step="0.1" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-indigo-500" value={form.trendFilterDev} onChange={(e) => handleFormChange('trendFilterDev', parseFloat(e.target.value))} />
                                                <input type="number" step="0.1" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.trendFilterDev} onChange={(e) => handleFormChange('trendFilterDev', parseFloat(e.target.value))} />
                                            </div>
                                            <p className="text-[9px] text-gray-500 mt-0.5 italic">Maximum allowed deviation from the regression line. Higher values allow more volatility.</p>
                                        </div>

                                        <div className={`col-span-2 p-2 rounded-lg border transition-all cursor-pointer ${form.enableTrendVolume ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-black/40 border-white/5 hover:border-white/20'}`} onClick={(e) => { e.stopPropagation(); handleFormChange('enableTrendVolume', !form.enableTrendVolume); }}>
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${form.enableTrendVolume ? 'bg-indigo-500' : 'bg-gray-700'}`}>
                                                        <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform ${form.enableTrendVolume ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                                    </div>
                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider flex items-center gap-1">
                                                        Volume Confirmation
                                                    </span>
                                                </div>
                                            </div>
                                            {form.enableTrendVolume && (
                                                <div className="mt-2 animate-fadeIn border-t border-white/5 pt-2 !cursor-auto" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex justify-between items-end mb-1">
                                                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Volume Spike Multiplier</label>
                                                        <span className="text-[12px] font-mono font-bold text-indigo-400">{form.trendVolumeMultiplier}x</span>
                                                    </div>
                                                    <input type="range" min="1.0" max="5.0" step="0.1" className="w-full h-1.5 accent-indigo-500 bg-white/10 rounded-lg appearance-none cursor-pointer" value={form.trendVolumeMultiplier} onChange={(e) => handleFormChange('trendVolumeMultiplier', parseFloat(e.target.value))} />
                                                    <p className="text-[9px] text-gray-500 mt-1 italic leading-tight">
                                                        Requires recent volume to be at least {form.trendVolumeMultiplier}x the average volume for the trend to be considered valid.
                                                    </p>
                                                </div>
                                            )}
                                        </div>

                                        <p className="col-span-2 text-[9.5px] text-gray-500 italic">Only enter trades if log-scaled linear regression trend supports the trade direction.</p>
                                    </div>
                                )}
                            </div>

                            {/* --- VPVR SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.vpvrEnabled ? 'bg-yellow-500/5 border-yellow-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('vpvrEnabled', !form.vpvrEnabled)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.vpvrEnabled ? 'bg-yellow-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.vpvrEnabled ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">VPVR High Volume Node Confirmation</span>
                                    </div>
                                </div>
                                {form.vpvrEnabled && (
                                    <div className="mt-2 pl-0.5 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Value Area Tolerance (%)</label>
                                        <div className="flex gap-2 items-center">
                                            <input type="range" min="0.05" max="2.0" step="0.05" className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-yellow-500" value={form.vpvrTolerance} onChange={(e) => handleFormChange('vpvrTolerance', parseFloat(e.target.value))} />
                                            <input type="number" step="0.05" className="w-16 bg-black/40 border border-white/10 rounded-lg p-1 text-white text-center font-mono text-[13px]" value={form.vpvrTolerance} onChange={(e) => handleFormChange('vpvrTolerance', parseFloat(e.target.value))} />
                                        </div>
                                        <p className="text-[9.5px] text-gray-500 mt-1 italic">Only enter trades if price is within this % of the Volume Profile High Volume Node.</p>
                                    </div>
                                )}
                            </div>

                            {/* --- ATR SECTION --- */}
                            <div className={`border rounded-lg p-2.5 transition-colors cursor-pointer ${form.atrEnabled ? 'bg-blue-500/5 border-blue-500/50' : 'bg-transparent border-white/10 hover:border-white/30'}`} onClick={() => handleFormChange('atrEnabled', !form.atrEnabled)}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className={`w-8 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${form.atrEnabled ? 'bg-blue-500' : 'bg-gray-700'}`}>
                                            <div className={`w-3 h-3 bg-white rounded-full shadow-md transform transition-transform duration-200 ${form.atrEnabled ? 'translate-x-4' : 'translate-x-0'}`}></div>
                                        </div>
                                        <span className="text-[13px] font-black text-white uppercase tracking-wider">ATR Volatility Based Stops</span>
                                    </div>
                                </div>
                                {form.atrEnabled && (
                                    <div className="mt-2 pl-0.5 grid grid-cols-2 gap-2 animate-fadeIn" onClick={e => e.stopPropagation()}>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">ATR Period</label>
                                            <input type="number" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.atrPeriod} onChange={(e) => handleFormChange('atrPeriod', parseInt(e.target.value))} />
                                        </div>
                                        <div>
                                            <label className="text-[10px] font-bold text-gray-400 uppercase mb-0.5 block">Multiplier</label>
                                            <input type="number" step="0.1" className="w-full bg-black/40 border border-white/10 rounded-lg p-1.5 text-white text-center font-mono text-[13px]" value={form.atrMultiplier} onChange={(e) => handleFormChange('atrMultiplier', parseFloat(e.target.value))} />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* --- STICKY SAAS FOOTER DOCK --- */}
                <div className="px-3 py-2 border-t border-amber-500/20 bg-[#04070e]/95 shrink-0 space-y-1.5">

                    {/* Live Armed Pre-Deploy Telemetry Pills */}
                    <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-[#0a101d]/90 border border-white/10 text-[9.5px] font-mono overflow-x-auto hide-scrollbar">
                        <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`px-1.5 py-0.2 rounded font-black uppercase border ${form.isPaper ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/20 border-rose-500/50 text-rose-300'}`}>
                                {form.isPaper ? 'SIM' : 'REAL API'}
                            </span>
                            <span className="text-gray-300 font-bold">
                                {tradingMode === 'futures' ? `${form.leverage}x FUT` : 'SPOT'} • {currencyPrefix}{form.amount}{currencySuffix}
                            </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
                                🎯 {triggersArmedCount}
                            </span>
                            <span className="px-1.5 py-0.2 rounded bg-blue-500/15 border border-blue-500/30 text-blue-300 font-bold">
                                🛡️ {riskArmedCount}
                            </span>
                            <span className="px-1.5 py-0.2 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 font-bold">
                                🔬 {advArmedCount}
                            </span>
                        </div>
                    </div>

                    {/* --- ACTIVE BOT WARNING BANNER (Option C) --- */}
                    {existingBot && (
                        <div className="p-2 rounded-xl border border-amber-500/40 bg-amber-500/10 animate-fadeIn">
                            <div className="flex items-center gap-1.5 mb-1">
                                <svg className="w-3 h-3 text-amber-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                <p className="text-[10.5px] font-mono font-black text-amber-300 uppercase tracking-wider">Active Bot Detected on {existingBot.market}</p>
                            </div>
                            <p className="text-[10px] text-gray-300 mb-1.5 pl-4">
                                <span className="text-white font-bold">"{existingBot.name}"</span> is currently <span className="text-emerald-400 font-bold">running</span>. Choose an action:
                            </p>
                            <div className="flex gap-1.5 pl-4">
                                <button
                                    type="button"
                                    onClick={() => setDeployMode('update')}
                                    className={`flex-1 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all border cursor-pointer ${deployMode === 'update'
                                            ? 'bg-blue-500/25 border-blue-400/60 text-blue-300 shadow-[0_0_8px_rgba(59,130,246,0.2)]'
                                            : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/20'
                                        }`}
                                >
                                    ⚙️ Update Existing
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDeployMode('new')}
                                    className={`flex-1 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all border cursor-pointer ${deployMode === 'new'
                                            ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.2)]'
                                            : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/20'
                                        }`}
                                >
                                    🚀 Deploy New Bot
                                </button>
                            </div>
                        </div>
                    )}

                    {errorMsg && (
                        <p className={`text-[11.5px] font-mono font-bold text-center py-1 px-2 rounded-lg border ${errorMsg.includes('Success') ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35' : 'text-rose-300 bg-rose-500/15 border-rose-500/35'}`}>
                            {errorMsg}
                        </p>
                    )}

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isLoading}
                            className="w-[88px] h-9 sm:h-10 bg-white/[0.04] hover:bg-white/10 text-gray-300 border border-white/10 rounded-lg text-[11.5px] font-mono font-bold transition-all cursor-pointer shrink-0"
                        >
                            CANCEL
                        </button>
                        <button
                            type="button"
                            onClick={handleDeploy}
                            disabled={isLoading}
                            className={`flex-1 h-9 sm:h-10 rounded-lg font-mono font-black text-white text-[12.5px] tracking-wider uppercase transition-all shadow-[0_0_15px_rgba(245,158,11,0.25)] cursor-pointer active:scale-[0.99] ${isLoading
                                    ? 'bg-gray-600 cursor-not-allowed opacity-70'
                                    : (existingBot && deployMode === 'update')
                                        ? 'bg-gradient-to-r from-blue-500 to-indigo-600 hover:brightness-110'
                                        : tradingMode === 'futures'
                                            ? 'bg-gradient-to-r from-orange-500 to-red-600 hover:brightness-110'
                                            : 'bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110'
                                }`}
                        >
                            {isLoading
                                ? 'PROCESSING...'
                                : (existingBot && deployMode === 'update')
                                    ? '⚙️ UPDATE CONFIGURATION'
                                    : tradingMode === 'futures'
                                        ? '⚡ DEPLOY FUTURE BOT'
                                        : '🚀 DEPLOY SNIPER'
                            }
                        </button>
                    </div>

                    {/* Footer Status Bar */}
                    <div className="flex items-center justify-between text-[9.5px] font-mono text-gray-500 select-none">
                        <span className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
                            Level 2 Sniper Engine Ready
                        </span>
                        <span className="text-[9px] text-gray-400">
                            Drag header to position anywhere
                        </span>
                    </div>
                </div>
            </>
            )}
            </div>,
            document.body
        );
    };

const InputField = ({ label, value, onChange, step = 1 }: any) => (
    <div>
        <label className="text-[10px] font-mono font-bold text-gray-400 uppercase mb-1 block">{label}</label>
        <input
            type="number"
            step={step}
            className="w-full bg-[#0a101d] border border-white/10 focus:border-cyan-400/60 rounded-lg py-1.5 px-2.5 text-white text-[13px] font-mono font-bold outline-none transition-colors"
            value={Number.isNaN(value) ? '' : (value ?? '')}
            onChange={(e) => {
                const raw = e.target.value;
                if (raw === '') {
                    onChange('');
                    return;
                }
                const parsed = parseFloat(raw);
                onChange(Number.isNaN(parsed) ? '' : parsed);
            }}
        />
    </div>
);

const DualInput = ({
    label,
    valuePct,
    onChangePct,
    currentPrice,
    direction,
    mode,
    precision = 4
}: any) => {
    // Internal state for the price input to avoid jitter
    const [priceStr, setPriceStr] = useState('');
    const [inputType, setInputType] = useState<'price' | 'gap'>('price');
    const [lastInputType, setLastInputType] = useState(inputType);

    useEffect(() => {
        let newPrice = currentPrice;
        const newDistance = (valuePct / 100) * currentPrice;

        if (mode === 'stop_loss') {
            newPrice = direction === 'long'
                ? currentPrice * (1 - valuePct / 100)
                : currentPrice * (1 + valuePct / 100);
        } else {
            newPrice = direction === 'long'
                ? currentPrice * (1 + valuePct / 100)
                : currentPrice * (1 - valuePct / 100);
        }

        const forceUpdate = inputType !== lastInputType;
        if (forceUpdate) setLastInputType(inputType);

        if (inputType === 'price') {
            // Initialize or sync if drastically different (e.g. symbol changed)
            if (forceUpdate || !priceStr || Math.abs(parseFloat(priceStr) - newPrice) > (currentPrice * 0.001)) {
                setPriceStr(newPrice.toFixed(precision));
            }
        } else {
            if (forceUpdate || !priceStr || Math.abs(parseFloat(priceStr) - newDistance) > (currentPrice * 0.001)) {
                setPriceStr(newDistance.toFixed(precision));
            }
        }
    }, [valuePct, currentPrice, direction, mode, precision, priceStr, inputType, lastInputType]);

    const handlePriceChange = (e: any) => {
        const pStr = e.target.value;
        setPriceStr(pStr);
        const p = parseFloat(pStr);
        if (isNaN(p) || p <= 0 || currentPrice <= 0) return;

        let newPct = 0;
        if (inputType === 'price') {
            if (mode === 'stop_loss') {
                if (direction === 'long') newPct = (1 - (p / currentPrice)) * 100;
                else newPct = ((p / currentPrice) - 1) * 100;
            } else {
                if (direction === 'long') newPct = ((p / currentPrice) - 1) * 100;
                else newPct = (1 - (p / currentPrice)) * 100;
            }
        } else {
            // It's gap/distance
            newPct = (p / currentPrice) * 100;
        }

        if (newPct < 0.01) newPct = 0.01;
        if (newPct > 100 && mode === 'stop_loss') newPct = 100;

        onChangePct(parseFloat(newPct.toFixed(2)));
    };

    const toggleInputType = (e: React.MouseEvent) => {
        e.preventDefault();
        setInputType(prev => prev === 'price' ? 'gap' : 'price');
    };

    return (
        <div className="flex flex-col bg-[#04070e]/90 border border-white/10 rounded-xl p-2 focus-within:border-cyan-400/60 transition-colors">
            <div className="flex justify-between items-center mb-1">
                <label className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-tight flex items-center gap-1">
                    {label}
                    <span className="bg-[#0a101d] px-1 py-0.2 rounded text-[8.5px] text-gray-400 font-mono border border-white/10">
                        {direction === 'long' ? 'LONG' : 'SHORT'}
                    </span>
                </label>
            </div>
            <div className="flex gap-1 items-center">
                <div className="relative flex-1 min-w-0 group">
                    <span
                        className="absolute z-10 left-1 top-1/2 -translate-y-1/2 text-cyan-300 font-mono font-bold text-[9px] cursor-pointer hover:text-white bg-[#0a101d] hover:bg-white/10 px-1 py-0.5 rounded transition-all select-none border border-white/10 shadow-sm"
                        onClick={toggleInputType}
                        title={`Toggle input: currently entering ${inputType === 'price' ? 'Asset Price' : 'Spread Gap'}`}
                    >
                        {inputType === 'price' ? '$' : 'GAP'}
                    </span>
                    <input
                        type="number"
                        step={1 / Math.pow(10, precision)}
                        className={`w-full bg-[#0a101d] border border-white/10 rounded-md py-1 ${inputType === 'price' ? 'pl-6' : 'pl-8'} pr-1 text-white outline-none font-mono font-bold text-[12px] focus:border-cyan-400/60 transition-all`}
                        value={priceStr}
                        onChange={handlePriceChange}
                        placeholder={inputType === 'price' ? 'Price' : 'Gap'}
                    />
                </div>
                <div className="text-gray-600 font-black text-[13px] shrink-0">≈</div>
                <div className="relative w-[60px] shrink-0 group">
                    <input
                        type="number"
                        step="0.1"
                        className="w-full bg-brand-primary/10 border border-brand-primary/30 rounded-md py-1 pr-4 pl-1 text-brand-primary outline-none font-mono text-[12px] text-right focus:bg-brand-primary/20 focus:border-brand-primary transition-all"
                        value={valuePct}
                        onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            onChangePct(isNaN(val) ? 0 : val);

                            // Re-sync Price String immediately
                            const valNum = isNaN(val) ? 0 : val;
                            if (inputType === 'price') {
                                let newPrice = currentPrice;
                                if (mode === 'stop_loss') {
                                    newPrice = direction === 'long' ? currentPrice * (1 - valNum / 100) : currentPrice * (1 + valNum / 100);
                                } else {
                                    newPrice = direction === 'long' ? currentPrice * (1 + valNum / 100) : currentPrice * (1 - valNum / 100);
                                }
                                setPriceStr(newPrice.toFixed(precision));
                            } else {
                                const newDistance = (valNum / 100) * currentPrice;
                                setPriceStr(newDistance.toFixed(precision));
                            }
                        }}
                    />
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-brand-primary font-mono text-[11px] group-focus-within:text-white transition-colors">%</span>
                </div>
            </div>
        </div>
    );
};
