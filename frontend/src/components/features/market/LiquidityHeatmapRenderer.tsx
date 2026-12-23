import React, { useCallback, useState } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import type { HeatmapHistoryMode, HeatmapMode, HeatmapRenderEngine } from '../../../types/orderflow';
import { WebGLHeatmapCanvas } from './WebGLHeatmapCanvas';

export type HeatmapPalette = 'emerald-amber' | 'bookmap' | 'ice-fire' | 'viridis';

export interface HeatmapLevel {
    price: number;
    volume: number;
    peakVolume?: number;
    pulledDelta?: number;
    notional?: number;
    type: 'bid' | 'ask';
}

export interface HeatmapDataPoint {
    time: number; // Candle-aligned Unix timestamp (seconds)
    bucketSize?: number;
    levels: HeatmapLevel[];
}

export interface BookmapSlice {
    tsMs: number;
    levels: HeatmapLevel[];
}

interface LiquidityHeatmapRendererProps {
    chart: IChartApi | null;
    series: ISeriesApi<'Candlestick'> | null;
    data: HeatmapDataPoint[];
    bookmapSlices?: BookmapSlice[];
    liveLevels?: HeatmapLevel[];
    bucketSize?: number;
    palette?: HeatmapPalette;
    mode?: HeatmapMode;
    renderEngine?: HeatmapRenderEngine;
    historyMode?: HeatmapHistoryMode;
    minIntensityPct?: number;
    opacity?: number;
    showPulledWalls?: boolean;
    livePulse?: boolean;
    depthCurve?: boolean;
    whaleRays?: boolean;
    domGauge?: boolean;
    miniRibbon?: boolean;
    absorptionHalo?: boolean;
    showVolumeDots?: boolean;
    minDotNotionalUsd?: number;
    symbol?: string;
    exchange?: string;
    interval?: string;
    leftAxisOffset?: number;
    showColorbar?: boolean;
}

/**
 * Institutional Bookmap / TradingLite-style L2 Liquidity Heatmap Renderer:
 * - P98 percentile + log-perceptual normalization (a single whale spoof never flattens the whole heatmap).
 * - Multi-palette selector (`emerald-amber`, `bookmap`, `ice-fire`, `viridis`) with Light/Dark contrast.
 * - Native `OrderFlowRenderSyncPrimitive` (`zOrder: 'bottom'`) for 0-lag frame lock on GPU (WebGL2) and 2D Canvas.
 */
export const LiquidityHeatmapRenderer: React.FC<LiquidityHeatmapRendererProps> = ({
    chart,
    series,
    data,
    bookmapSlices,
    liveLevels,
    bucketSize = 0,
    palette = 'emerald-amber',
    mode = 'candle',
    renderEngine = 'webgl2',
    historyMode = 'fade',
    minIntensityPct = 18,
    opacity = 0.78,
    showPulledWalls = false,
    livePulse = true,
    depthCurve = true,
    whaleRays = true,
    domGauge = true,
    miniRibbon = true,
    absorptionHalo = true,
    showVolumeDots = true,
    minDotNotionalUsd = 10000,
    symbol,
    exchange,
    interval = '1m',
    showColorbar = true,
}) => {
    const [glFallback, setGlFallback] = useState(false);
    const handleFallback2D = useCallback(() => setGlFallback(true), []);

    return (
        <WebGLHeatmapCanvas
            chart={chart}
            series={series}
            data={data}
            bookmapSlices={bookmapSlices}
            liveLevels={liveLevels}
            bucketSize={bucketSize}
            palette={palette}
            mode={mode}
            renderEngine={glFallback ? 'canvas2d' : renderEngine}
            historyMode={historyMode}
            minIntensityPct={minIntensityPct}
            opacity={opacity}
            showPulledWalls={showPulledWalls}
            livePulse={livePulse}
            depthCurve={depthCurve}
            whaleRays={whaleRays}
            domGauge={domGauge}
            miniRibbon={miniRibbon}
            absorptionHalo={absorptionHalo}
            showVolumeDots={showVolumeDots}
            minDotNotionalUsd={minDotNotionalUsd}
            symbol={symbol}
            exchange={exchange}
            interval={interval}
            showColorbar={showColorbar}
            onFallback2D={handleFallback2D}
        />
    );
};
