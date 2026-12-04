export type WallHunterPresetId =
    | 'safe_scalp'
    | 'balanced_sniper'
    | 'trend_breakout'
    | 'aggressive_momentum';

export interface WallHunterPreset {
    id: WallHunterPresetId;
    name: string;
    shortName: string;
    riskBadge: 'LOW RISK' | 'BALANCED' | 'TREND PRO' | 'HIGH FREQ';
    accent: 'emerald' | 'cyan' | 'indigo' | 'orange';
    description: string;
    highlights: string[];
    recommendedLeverage: number;
    patch: Record<string, any>;
}

/**
 * Curated SaaS 1-Click Presets for WallHunter Spot & Futures.
 * Every field name is verified 1:1 against WallHunterModal `form` state.
 * Always preserves user's pair, exchange, API key, paper/live toggle, and trade amount.
 */
export const WALLHUNTER_PRESETS: WallHunterPreset[] = [
    {
        id: 'safe_scalp',
        name: 'Safe L2 Scalp',
        shortName: 'Safe Scalp',
        riskBadge: 'LOW RISK',
        accent: 'emerald',
        description: 'Confirmed whale walls (3s) + BTC anti-fakeout + tight 0.6% SL & auto-breakeven.',
        highlights: ['Confirmed Walls (3s)', 'BTC Guard', '0.6% SL + Breakeven', 'Auto Fibo TP'],
        recommendedLeverage: 3,
        patch: {
            selectedStrategy: 'wall_hunter',
            spoofTime: 3.0,
            enableWallTrigger: true,
            enableAbsorption: false,
            enableIcebergTrigger: false,
            enableLiqTrigger: false,
            enableGodModeEntryTrigger: false,
            enableUtBot: false,
            enableUtEntryTrigger: false,
            enableUtTrendFilter: false,
            enableUtTrailingSl: false,
            enableSupertrendBot: false,
            enableSupertrendEntryTrigger: false,
            enableSupertrendTrendFilter: false,
            enableSupertrendTrailingSl: false,
            enableDualEngine: false,
            enableTrendFilter: false,
            enableMicroScalp: false,
            enableBtcCorrelation: true,
            btcCorrelationThreshold: 0.7,
            enableRiskSl: true,
            risk: 0.6,
            enableBreakevenSl: true,
            breakevenTriggerPct: 0.35,
            breakevenTargetPct: 0.1,
            enableTsl: false,
            enablePartialTp: false,
            enableAutoFiboTp: true,
            autoFiboTargetLevel: 0.236,
            marginMode: 'isolated',
            leverage: 3,
            reduceOnly: true,
        },
    },
    {
        id: 'balanced_sniper',
        name: 'Balanced Sniper',
        shortName: 'Balanced',
        riskBadge: 'BALANCED',
        accent: 'cyan',
        description: 'Whale walls + CVD absorption + UT Bot trend alignment + 50% partial TP & trailing SL.',
        highlights: ['Walls + CVD', 'UT Trend Filter', '1.0% SL + TSL', '50% Partial TP'],
        recommendedLeverage: 5,
        patch: {
            selectedStrategy: 'wall_hunter',
            spoofTime: 2.0,
            enableWallTrigger: true,
            enableAbsorption: true,
            absorptionThreshold: 50000,
            absorptionWindow: 10,
            enableIcebergTrigger: false,
            enableLiqTrigger: false,
            enableGodModeEntryTrigger: false,
            enableUtBot: true,
            enableUtTrendFilter: true,
            enableUtEntryTrigger: false,
            enableUtTrailingSl: false,
            utBotTimeframe: '5m',
            enableSupertrendBot: false,
            enableSupertrendEntryTrigger: false,
            enableSupertrendTrendFilter: false,
            enableSupertrendTrailingSl: false,
            enableDualEngine: false,
            enableTrendFilter: false,
            enableMicroScalp: false,
            enableBtcCorrelation: true,
            btcCorrelationThreshold: 0.65,
            enableRiskSl: true,
            risk: 1.0,
            enableBreakevenSl: true,
            breakevenTriggerPct: 0.5,
            breakevenTargetPct: 0.15,
            enablePartialTp: true,
            partialTp: 50,
            partialTpTriggerPct: 0.8,
            enableTsl: true,
            tsl: 0.35,
            tslActivationPct: 0.6,
            enableAutoFiboTp: true,
            marginMode: 'isolated',
            leverage: 5,
            reduceOnly: true,
        },
    },
    {
        id: 'trend_breakout',
        name: 'Trend Breakout Pro',
        shortName: 'Trend Pro',
        riskBadge: 'TREND PRO',
        accent: 'indigo',
        description: 'UT Bot crossover + Supertrend trend confluence with dynamic Supertrend trailing SL.',
        highlights: ['UT Crossover', 'Supertrend Filter', 'Dynamic TSL', '1.5% Initial SL'],
        recommendedLeverage: 7,
        patch: {
            selectedStrategy: 'wall_hunter',
            spoofTime: 1.0,
            enableWallTrigger: true,
            enableAbsorption: false,
            enableIcebergTrigger: false,
            enableLiqTrigger: false,
            enableGodModeEntryTrigger: false,
            enableUtBot: true,
            enableUtEntryTrigger: true,
            enableUtTrendFilter: true,
            enableUtTrailingSl: false,
            utBotTimeframe: '15m',
            enableSupertrendBot: true,
            enableSupertrendTrendFilter: true,
            enableSupertrendEntryTrigger: false,
            enableSupertrendTrailingSl: true,
            supertrendTimeframe: '15m',
            enableDualEngine: false,
            enableTrendFilter: true,
            trendFilterMode: 'auto',
            enableMicroScalp: false,
            enableBtcCorrelation: true,
            enableRiskSl: true,
            risk: 1.5,
            enableBreakevenSl: true,
            breakevenTriggerPct: 0.8,
            breakevenTargetPct: 0.2,
            enablePartialTp: true,
            partialTp: 40,
            partialTpTriggerPct: 1.2,
            enableTsl: false,
            enableAutoFiboTp: true,
            marginMode: 'isolated',
            leverage: 7,
            reduceOnly: true,
        },
    },
    {
        id: 'aggressive_momentum',
        name: 'Momentum Hunter',
        shortName: 'Momentum',
        riskBadge: 'HIGH FREQ',
        accent: 'orange',
        description: 'Instant wall snipe (0s) + Iceberg absorption + Liquidation cascade & micro-scalping.',
        highlights: ['Instant Walls (0s)', 'Iceberg + Liq', 'Micro-Scalp', '10x Isolated'],
        recommendedLeverage: 10,
        patch: {
            selectedStrategy: 'wall_hunter',
            spoofTime: 0.0,
            enableWallTrigger: true,
            enableAbsorption: true,
            absorptionThreshold: 40000,
            enableIcebergTrigger: true,
            icebergMinAbsorbedVol: 75000,
            icebergTimeWindowSecs: 10,
            enableLiqTrigger: true,
            enableGodModeEntryTrigger: false,
            enableUtBot: false,
            enableUtEntryTrigger: false,
            enableUtTrendFilter: false,
            enableUtTrailingSl: false,
            enableSupertrendBot: false,
            enableSupertrendEntryTrigger: false,
            enableSupertrendTrendFilter: false,
            enableSupertrendTrailingSl: false,
            enableDualEngine: false,
            enableTrendFilter: false,
            enableMicroScalp: true,
            enableBtcCorrelation: false,
            enableRiskSl: true,
            risk: 1.2,
            enableBreakevenSl: true,
            breakevenTriggerPct: 0.45,
            breakevenTargetPct: 0.1,
            enablePartialTp: false,
            enableTsl: true,
            tsl: 0.25,
            tslActivationPct: 0.45,
            enableAutoFiboTp: true,
            marginMode: 'isolated',
            leverage: 10,
            reduceOnly: true,
        },
    },
];

export function applyWallHunterPreset<T extends Record<string, any>>(
    prevForm: T,
    preset: WallHunterPreset,
    tradingMode: 'spot' | 'futures'
): T {
    const next: Record<string, any> = {
        ...prevForm,
        ...preset.patch,
        // Explicitly preserve user's identity, pair, exchange, paper/live, and allocation
        symbol: prevForm.symbol,
        exchange: prevForm.exchange,
        apiKeyId: prevForm.apiKeyId,
        isPaper: prevForm.isPaper,
        amount: prevForm.amount,
        botName: prevForm.botName,
    };

    if (tradingMode === 'spot') {
        next.leverage = 1;
    } else {
        next.leverage = preset.recommendedLeverage;
    }

    return next as T;
}
