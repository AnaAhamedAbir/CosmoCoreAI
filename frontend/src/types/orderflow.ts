export type FootprintMode = 'bid-ask' | 'delta' | 'imbalance';
export type FootprintViewMode = 'pro' | 'signal';
export type FootprintLayoutStyle = 'overlay' | 'atas';
export type HeatmapPalette = 'emerald-amber' | 'bookmap' | 'ice-fire' | 'viridis';
export type HeatmapMode = 'candle' | 'bookmap';
export type HeatmapRenderEngine = 'webgl2' | 'canvas2d';
export type HeatmapHistoryMode = 'live' | 'fade' | 'full';

export interface OrderFlowViewConfig {
    heatmapPalette: HeatmapPalette;
    heatmapMode: HeatmapMode;
    heatmapRenderEngine: HeatmapRenderEngine;
    heatmapHistoryMode: HeatmapHistoryMode;
    heatmapMinIntensityPct: number; // 5..70% P98 cutoff (higher = cleaner, whale-only)
    heatmapOpacity: number; // 0.25..1.0 global alpha scale
    heatmapShowPulledWalls: boolean; // Pink dashed pulled/spoof outlines
    heatmapLivePulse: boolean; // +Added / -Pulled live order glow & ghost trail
    heatmapDepthCurve: boolean; // Smooth cumulative depth silhouette behind ladder
    heatmapWhaleRays: boolean; // Top-2 Bid/Ask whale laser rays + % distance
    heatmapDomGauge: boolean; // Live Bid/Ask dominance pill + spread beam
    heatmapMiniRibbon: boolean; // Compact live L2 tape strip in Candle mode
    heatmapAbsorptionHalo: boolean; // Halo ring when market trades collide with resting walls
    showVolumeDots: boolean;
    minDotNotionalUsd: number; // 0 = all trades, 10000 = $10K+, etc.
    showCandleBias: boolean; // Per-candle Buy/Sell dominance pill above top wick + Next candle flow bias
    candleBiasLookback: number; // Number of recent candles to annotate & sum for Next candle bias (3..100)
    footprintMode: FootprintMode;
    footprintViewMode: FootprintViewMode;
    footprintLayout: FootprintLayoutStyle;
    tickStep: number; // 0 = auto price-adaptive
    imbalanceRatio: number; // e.g. 3.0 = 300%
    stackedCount: number; // e.g. 3 consecutive diagonal imbalances
    showHistogramBars: boolean;
    dimCandles: boolean;
    showBottomMatrix: boolean;
    showSignalCallouts: boolean;
    showInspectorCard: boolean;
}

export const DEFAULT_ORDERFLOW_CONFIG: OrderFlowViewConfig = {
    heatmapPalette: 'emerald-amber',
    heatmapMode: 'candle',
    heatmapRenderEngine: 'webgl2',
    heatmapHistoryMode: 'fade',
    heatmapMinIntensityPct: 18,
    heatmapOpacity: 0.78,
    heatmapShowPulledWalls: false,
    heatmapLivePulse: true,
    heatmapDepthCurve: true,
    heatmapWhaleRays: true,
    heatmapDomGauge: true,
    heatmapMiniRibbon: true,
    heatmapAbsorptionHalo: true,
    showVolumeDots: true,
    minDotNotionalUsd: 10000,
    showCandleBias: true,
    candleBiasLookback: 10,
    footprintMode: 'bid-ask',
    footprintViewMode: 'pro',
    footprintLayout: 'overlay',
    tickStep: 0,
    imbalanceRatio: 3.0,
    stackedCount: 3,
    showHistogramBars: true,
    dimCandles: true,
    showBottomMatrix: false,
    showSignalCallouts: true,
    showInspectorCard: false,
};

const STORAGE_KEY = 'cosmo_orderflow_view_config_v1';

export function loadOrderFlowViewConfig(): OrderFlowViewConfig {
    if (typeof window === 'undefined') return { ...DEFAULT_ORDERFLOW_CONFIG };
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { ...DEFAULT_ORDERFLOW_CONFIG };
        const parsed = JSON.parse(raw);
        return {
            ...DEFAULT_ORDERFLOW_CONFIG,
            ...(parsed && typeof parsed === 'object' ? parsed : {}),
            heatmapHistoryMode:
                parsed?.heatmapHistoryMode === 'live' ||
                parsed?.heatmapHistoryMode === 'fade' ||
                parsed?.heatmapHistoryMode === 'full'
                    ? parsed.heatmapHistoryMode
                    : 'fade',
            heatmapMinIntensityPct:
                Number.isFinite(Number(parsed?.heatmapMinIntensityPct)) && Number(parsed.heatmapMinIntensityPct) >= 0
                    ? Math.min(75, Math.max(0, Math.round(Number(parsed.heatmapMinIntensityPct))))
                    : 18,
            heatmapOpacity:
                Number.isFinite(Number(parsed?.heatmapOpacity)) && Number(parsed.heatmapOpacity) > 0
                    ? Math.min(1.0, Math.max(0.2, Number(parsed.heatmapOpacity)))
                    : 0.78,
            heatmapShowPulledWalls: Boolean(parsed?.heatmapShowPulledWalls),
            heatmapLivePulse: parsed?.heatmapLivePulse !== undefined ? Boolean(parsed.heatmapLivePulse) : true,
            heatmapDepthCurve: parsed?.heatmapDepthCurve !== undefined ? Boolean(parsed.heatmapDepthCurve) : true,
            heatmapWhaleRays: parsed?.heatmapWhaleRays !== undefined ? Boolean(parsed.heatmapWhaleRays) : true,
            heatmapDomGauge: parsed?.heatmapDomGauge !== undefined ? Boolean(parsed.heatmapDomGauge) : true,
            heatmapMiniRibbon: parsed?.heatmapMiniRibbon !== undefined ? Boolean(parsed.heatmapMiniRibbon) : true,
            heatmapAbsorptionHalo: parsed?.heatmapAbsorptionHalo !== undefined ? Boolean(parsed.heatmapAbsorptionHalo) : true,
            minDotNotionalUsd:
                Number.isFinite(Number(parsed?.minDotNotionalUsd)) && Number(parsed.minDotNotionalUsd) >= 0
                    ? Number(parsed.minDotNotionalUsd)
                    : 10000,
            showCandleBias: parsed?.showCandleBias !== undefined ? Boolean(parsed.showCandleBias) : true,
            footprintLayout: parsed?.footprintLayout === 'atas' ? 'atas' : 'overlay',
            candleBiasLookback:
                Number.isFinite(Number(parsed?.candleBiasLookback)) && Number(parsed.candleBiasLookback) >= 3
                    ? Math.min(100, Math.max(3, Math.round(Number(parsed.candleBiasLookback))))
                    : 10,
            tickStep: Number.isFinite(Number(parsed?.tickStep)) && Number(parsed.tickStep) >= 0 ? Number(parsed.tickStep) : 0,
            imbalanceRatio:
                Number.isFinite(Number(parsed?.imbalanceRatio)) && Number(parsed.imbalanceRatio) >= 1.5
                    ? Math.min(10, Number(parsed.imbalanceRatio))
                    : 3.0,
            stackedCount:
                Number.isFinite(Number(parsed?.stackedCount)) && Number(parsed.stackedCount) >= 2
                    ? Math.min(8, Math.round(Number(parsed.stackedCount)))
                    : 3,
        };
    } catch {
        return { ...DEFAULT_ORDERFLOW_CONFIG };
    }
}

export function saveOrderFlowViewConfig(cfg: OrderFlowViewConfig): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {}
}
