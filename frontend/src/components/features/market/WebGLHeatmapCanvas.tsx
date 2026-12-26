import React, { useEffect, useRef, useCallback, useState } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import { useTheme } from '@/context/ThemeContext';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { safeDetachPrimitive } from '@/utils/chartLifecycle';
import { subscribeLiveTradeBatch } from '@/services/liveMarketHub';
import { alignCandleBucketSec, intervalToSec } from '../../../utils/candleTime';
import type { HeatmapHistoryMode, HeatmapMode, HeatmapPalette, HeatmapRenderEngine } from '../../../types/orderflow';
import type { BookmapSlice, HeatmapDataPoint, HeatmapLevel } from './LiquidityHeatmapRenderer';
import { formatCompactOrderflowNumber } from '../../../utils/orderflowMath';
import {
    computeBidAskDominance,
    findAbsorptionCollisions,
    LadderPulseTracker,
    PULSE_TTL_MS,
    selectTopWhaleRays,
} from '../../../utils/heatmapVisualEffects';
import { OrderFlowRenderSyncPrimitive } from './OrderFlowRenderSyncPrimitive';

interface WebGLHeatmapCanvasProps {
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
    showColorbar?: boolean;
    onFallback2D?: () => void;
}

interface VolumeDotBubble {
    tsMs: number;
    price: number;
    volume: number;
    notional: number;
    tradeCount: number;
    isBuy: boolean;
}

const VERT_SRC = `#version 300 es
in vec2 a_unitPos;
in vec4 a_rect;
in vec4 a_color;
uniform vec2 u_resolution;
out vec4 v_color;
void main() {
    vec2 px = a_rect.xy + a_unitPos * a_rect.zw;
    vec2 zeroToOne = px / u_resolution;
    vec2 clip = zeroToOne * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    v_color = a_color;
}`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 outColor;
void main() {
    // Premultiply RGB by alpha so Canvas2D drawImage composites with zero halo in both Light and Dark themes
    outColor = vec4(v_color.rgb * v_color.a, v_color.a);
}`;

function getRgbaTuple(
    curved: number,
    side: 'bid' | 'ask',
    palette: HeatmapPalette,
    isDark: boolean,
    opacityScale: number = 1.0
): [number, number, number, number] {
    const aScale = (isDark ? 1.0 : 0.88) * opacityScale;
    if (palette === 'bookmap') {
        if (curved < 0.32) {
            return isDark
                ? [30 / 255, 64 / 255, 175 / 255, 0.12 + curved * 0.65]
                : [37 / 255, 99 / 255, 235 / 255, 0.1 + curved * 0.5];
        }
        if (curved < 0.62) return [6 / 255, 182 / 255, 212 / 255, (0.28 + (curved - 0.32) * 1.1) * aScale];
        if (curved < 0.85) return [250 / 255, 204 / 255, 21 / 255, (0.55 + (curved - 0.62) * 1.1) * aScale];
        return [1.0, 245 / 255, 200 / 255, Math.min(0.92, (0.78 + (curved - 0.85) * 0.9) * aScale)];
    }
    if (palette === 'ice-fire') {
        if (side === 'bid') {
            if (curved < 0.45) return [56 / 255, 189 / 255, 248 / 255, (0.1 + curved * 0.5) * aScale];
            if (curved < 0.78) return [14 / 255, 165 / 255, 233 / 255, (0.32 + (curved - 0.45) * 0.85) * aScale];
            return [186 / 255, 230 / 255, 253 / 255, Math.min(0.9, (0.62 + (curved - 0.78) * 1.1) * aScale)];
        }
        if (curved < 0.45) return [244 / 255, 63 / 255, 94 / 255, (0.1 + curved * 0.5) * aScale];
        if (curved < 0.78) return [239 / 255, 68 / 255, 68 / 255, (0.32 + (curved - 0.45) * 0.85) * aScale];
        return [253 / 255, 186 / 255, 116 / 255, Math.min(0.9, (0.64 + (curved - 0.78) * 1.1) * aScale)];
    }
    if (palette === 'viridis') {
        if (curved < 0.35) return [72 / 255, 40 / 255, 120 / 255, (0.14 + curved * 0.65) * aScale];
        if (curved < 0.65) return [38 / 255, 130 / 255, 142 / 255, (0.34 + (curved - 0.35) * 0.9) * aScale];
        if (curved < 0.85) return [109 / 255, 205 / 255, 89 / 255, (0.56 + (curved - 0.65) * 1.0) * aScale];
        return [253 / 255, 231 / 255, 37 / 255, Math.min(0.92, (0.76 + (curved - 0.85) * 0.9) * aScale)];
    }
    if (side === 'bid') {
        if (curved < 0.45) return [6 / 255, 182 / 255, 212 / 255, (0.08 + curved * 0.45) * aScale];
        if (curved < 0.78) return [16 / 255, 185 / 255, 129 / 255, (0.28 + (curved - 0.45) * 0.8) * aScale];
        return [52 / 255, 211 / 255, 153 / 255, Math.min(0.88, (0.58 + (curved - 0.78) * 1.1) * aScale)];
    }
    if (curved < 0.45) return [245 / 255, 158 / 255, 11 / 255, (0.08 + curved * 0.45) * aScale];
    if (curved < 0.78) return [249 / 255, 115 / 255, 22 / 255, (0.28 + (curved - 0.45) * 0.8) * aScale];
    return [250 / 255, 204 / 255, 21 / 255, Math.min(0.88, (0.6 + (curved - 0.78) * 1.1) * aScale)];
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
    }
    return shader;
}

/**
 * Hardware-Accelerated WebGL2 Instanced-Quad Heatmap + Native Lightweight-Charts Primitive Sync.
 * Renders synchronously INSIDE Lightweight Charts' pane render loop (`zOrder: 'bottom'`) so both GPU (WebGL2)
 * and 2D Canvas heatmaps stay 100% locked to candlesticks with ZERO drag/pan/autoscale lag!
 */
export const WebGLHeatmapCanvas: React.FC<WebGLHeatmapCanvasProps> = ({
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
    onFallback2D,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';

    const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const primitiveRef = useRef<OrderFlowRenderSyncPrimitive | null>(null);
    const dotsPrimitiveRef = useRef<OrderFlowRenderSyncPrimitive | null>(null);
    const [glReady, setGlReady] = useState(false);

    const layoutMetaRef = useRef<{
        stripStart: number;
        stripW: number;
        barWidth: number;
        latestBarX: number;
        latestBarSec: number;
        latestBarRight: number;
        ladderRight: number;
        effNormCap: number;
        effBucket: number;
        coalescedLadder: HeatmapLevel[];
    }>({
        stripStart: 0,
        stripW: 0,
        barWidth: 10,
        latestBarX: 0,
        latestBarSec: 0,
        latestBarRight: 0,
        ladderRight: 0,
        effNormCap: 1,
        effBucket: 0,
        coalescedLadder: [],
    });

    const glStateRef = useRef<{
        gl: WebGL2RenderingContext;
        program: WebGLProgram;
        vao: WebGLVertexArrayObject;
        rectBuf: WebGLBuffer;
        colorBuf: WebGLBuffer;
        resLoc: WebGLUniformLocation | null;
        rectCapacity: number;
        rectData: Float32Array;
        colorData: Float32Array;
    } | null>(null);

    const dataRef = useRef(data);
    dataRef.current = data;
    const liveLevelsRef = useRef(liveLevels);
    liveLevelsRef.current = liveLevels;
    const bucketRef = useRef(bucketSize);
    bucketRef.current = bucketSize;
    const paletteRef = useRef(palette);
    paletteRef.current = palette;
    const modeRef = useRef(mode);
    modeRef.current = mode;
    const engineRef = useRef(renderEngine);
    engineRef.current = renderEngine;
    const historyModeRef = useRef<HeatmapHistoryMode>(historyMode);
    historyModeRef.current = historyMode;
    const minIntensityRef = useRef<number>(minIntensityPct);
    minIntensityRef.current = minIntensityPct;
    const opacityRef = useRef<number>(opacity);
    opacityRef.current = opacity;
    const showPulledRef = useRef<boolean>(showPulledWalls);
    showPulledRef.current = showPulledWalls;
    const livePulseRef = useRef<boolean>(livePulse);
    livePulseRef.current = livePulse;
    const depthCurveRef = useRef<boolean>(depthCurve);
    depthCurveRef.current = depthCurve;
    const whaleRaysRef = useRef<boolean>(whaleRays);
    whaleRaysRef.current = whaleRays;
    const domGaugeRef = useRef<boolean>(domGauge);
    domGaugeRef.current = domGauge;
    const miniRibbonRef = useRef<boolean>(miniRibbon);
    miniRibbonRef.current = miniRibbon;
    const absorptionHaloRef = useRef<boolean>(absorptionHalo);
    absorptionHaloRef.current = absorptionHalo;
    const dotsRef = useRef(showVolumeDots);
    dotsRef.current = showVolumeDots;
    const minDotNotionalRef = useRef(minDotNotionalUsd);
    minDotNotionalRef.current = minDotNotionalUsd;
    const intervalRef = useRef(interval);
    intervalRef.current = interval;
    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;
    const colorbarRef = useRef(showColorbar);
    colorbarRef.current = showColorbar;

    // Continuous Sub-Second Bookmap / Candle Mini-Ribbon timeline + Trade Volume Dots + Live Pulse tracker
    const bookmapSlicesRef = useRef<BookmapSlice[]>([]);
    const candleMiniSlicesRef = useRef<BookmapSlice[]>([]);
    const bookmapFallbackSeededRef = useRef<boolean>(false);
    const bookmapBackendHydratedRef = useRef<boolean>(false);
    const lastRepaintAtRef = useRef<number>(0);
    const repaintCapTimerRef = useRef<number | null>(null);
    const bubblesRef = useRef<VolumeDotBubble[]>([]);
    const pulseTrackerRef = useRef<LadderPulseTracker>(new LadderPulseTracker());
    const pulseDecayTimerRef = useRef<number | null>(null);
    const haloDecayTimerRef = useRef<number | null>(null);

    const requestCappedRepaint = useCallback(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        const minFrameMs = isThermalGuardActive() ? 110 : 16.6;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const elapsed = now - lastRepaintAtRef.current;
        if (elapsed >= minFrameMs) {
            lastRepaintAtRef.current = now;
            primitiveRef.current?.requestUpdate();
            dotsPrimitiveRef.current?.requestUpdate();
            return;
        }
        if (repaintCapTimerRef.current === null && typeof window !== 'undefined') {
            repaintCapTimerRef.current = window.setTimeout(() => {
                repaintCapTimerRef.current = null;
                lastRepaintAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
                if (typeof document === 'undefined' || !document.hidden) {
                    primitiveRef.current?.requestUpdate();
                    dotsPrimitiveRef.current?.requestUpdate();
                }
            }, Math.max(1, Math.ceil(minFrameMs - elapsed)));
        }
    }, []);

    // Clear history ONLY when switching trading symbol/exchange (and reset stale bar layout on interval change)
    useEffect(() => {
        bookmapSlicesRef.current = [];
        candleMiniSlicesRef.current = [];
        bookmapFallbackSeededRef.current = false;
        bookmapBackendHydratedRef.current = false;
        bubblesRef.current = [];
        pulseTrackerRef.current.reset();
        layoutMetaRef.current = {
            stripStart: 0,
            stripW: 0,
            barWidth: 10,
            latestBarX: 0,
            latestBarSec: 0,
            latestBarRight: 0,
            ladderRight: 0,
            effNormCap: 1,
            effBucket: 0,
            coalescedLadder: [],
        };
    }, [symbol, exchange]);

    // Pre-load persisted backend Bookmap slices on mount / reload / symbol switch so the ribbon never starts blank.
    // Candle `data` can seed immediately as a fast placeholder without blocking richer backend `bookmapSlices` arrival.
    useEffect(() => {
        if (bookmapBackendHydratedRef.current) return;
        const hasBackendSlices = Boolean(bookmapSlices && bookmapSlices.length > 0);
        if (!hasBackendSlices && bookmapFallbackSeededRef.current) return;

        const sourceSlices: BookmapSlice[] = hasBackendSlices
            ? bookmapSlices!
            : data.length > 1
              ? data
                    .filter((pt) => pt.levels && pt.levels.length > 0)
                    .map((pt) => ({ tsMs: pt.time * 1000, levels: pt.levels }))
              : [];
        if (sourceSlices.length === 0) return;

        const thermal = isThermalGuardActive();
        const maxBookmapSlices = thermal ? 85 : 220;
        const maxMiniSlices = thermal ? 28 : 52;

        const existingBm = bookmapSlicesRef.current;
        const lastHistTs = sourceSlices[sourceSlices.length - 1].tsMs;
        const liveTailBm = existingBm.filter((s) => s.tsMs > lastHistTs);
        const mergedBm = [...sourceSlices, ...liveTailBm].slice(-maxBookmapSlices);
        bookmapSlicesRef.current = mergedBm;

        const existingMini = candleMiniSlicesRef.current;
        const liveTailMini = existingMini.filter((s) => s.tsMs > lastHistTs);
        const mergedMini = [...sourceSlices.slice(-maxMiniSlices), ...liveTailMini].slice(-maxMiniSlices);
        candleMiniSlicesRef.current = mergedMini;

        if (hasBackendSlices && sourceSlices.length >= 2) {
            bookmapBackendHydratedRef.current = true;
            bookmapFallbackSeededRef.current = true;
        } else if (sourceSlices.length >= 2) {
            bookmapFallbackSeededRef.current = true;
        }
        requestCappedRepaint();
    }, [bookmapSlices, data, symbol, exchange, requestCappedRepaint]);

    useEffect(() => {
        layoutMetaRef.current.latestBarSec = 0;
        layoutMetaRef.current.latestBarX = 0;
    }, [interval]);

    // Pre-seed Bookmap OR Candle Mini-Ribbon slices + ingest Live Order Pulse events (no 60fps loop!)
    useEffect(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        const latestLevels =
            liveLevels && liveLevels.length > 0
                ? liveLevels
                : data.length > 0
                  ? data[data.length - 1].levels
                  : null;
        if (!latestLevels || latestLevels.length === 0) return;

        const thermal = isThermalGuardActive();
        const nowMs = Date.now();

        // 1. Live Pulse delta tracking (+Added / -Pulled)
        if (livePulse) {
            const addedPulse = pulseTrackerRef.current.ingest(latestLevels, bucketSize, nowMs);
            if (addedPulse && typeof window !== 'undefined') {
                if (pulseDecayTimerRef.current !== null) {
                    window.clearTimeout(pulseDecayTimerRef.current);
                }
                // One-shot repaint after TTL expires so glow/ghost cleanly clears without polling
                pulseDecayTimerRef.current = window.setTimeout(() => {
                    pulseDecayTimerRef.current = null;
                    if (typeof document === 'undefined' || !document.hidden) {
                        primitiveRef.current?.requestUpdate();
                    }
                }, PULSE_TTL_MS + 80);
            }
        }

        // 2. Bookmap full ribbon OR compact Candle-mode Mini Ribbon slices
        if (mode === 'bookmap') {
            const sliceStepMs = thermal ? 360 : 180;
            const maxSlices = thermal ? 85 : 220;
            const slices = bookmapSlicesRef.current;
            if (slices.length === 0) {
                slices.push({ tsMs: nowMs - sliceStepMs, levels: latestLevels });
                slices.push({ tsMs: nowMs, levels: latestLevels });
            } else if (nowMs - slices[slices.length - 1].tsMs < sliceStepMs) {
                slices[slices.length - 1] = { tsMs: nowMs, levels: latestLevels };
            } else {
                slices.push({ tsMs: nowMs, levels: latestLevels });
                if (slices.length > maxSlices) slices.splice(0, slices.length - maxSlices);
            }
        } else if (miniRibbon) {
            const sliceStepMs = thermal ? 500 : 260;
            const maxSlices = thermal ? 28 : 52;
            const slices = candleMiniSlicesRef.current;
            if (slices.length === 0) {
                slices.push({ tsMs: nowMs - sliceStepMs, levels: latestLevels });
                slices.push({ tsMs: nowMs, levels: latestLevels });
            } else if (nowMs - slices[slices.length - 1].tsMs < sliceStepMs) {
                slices[slices.length - 1] = { tsMs: nowMs, levels: latestLevels };
            } else {
                slices.push({ tsMs: nowMs, levels: latestLevels });
                if (slices.length > maxSlices) slices.splice(0, slices.length - maxSlices);
            }
        }
    }, [mode, miniRibbon, livePulse, bucketSize, liveLevels, data]);

    useEffect(() => {
        return () => {
            if (pulseDecayTimerRef.current !== null && typeof window !== 'undefined') {
                window.clearTimeout(pulseDecayTimerRef.current);
            }
            if (haloDecayTimerRef.current !== null && typeof window !== 'undefined') {
                window.clearTimeout(haloDecayTimerRef.current);
            }
        };
    }, []);

    // Subscribe to lossless trade batches for coalesced Bookmap Whale Volume Dots & Absorption Halos
    useEffect(() => {
        if (!symbol || !exchange || (!showVolumeDots && !absorptionHalo)) return;
        let lastRepaintAt = 0;
        let repaintTimer: number | null = null;
        const scheduleSafeRepaint = () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            const minGapMs = isThermalGuardActive() ? 200 : 60;
            const now = Date.now();
            const elapsed = now - lastRepaintAt;
            if (elapsed >= minGapMs) {
                lastRepaintAt = now;
                primitiveRef.current?.requestUpdate();
                dotsPrimitiveRef.current?.requestUpdate();
            } else if (repaintTimer === null && typeof window !== 'undefined') {
                repaintTimer = window.setTimeout(() => {
                    repaintTimer = null;
                    lastRepaintAt = Date.now();
                    if (typeof document === 'undefined' || !document.hidden) {
                        primitiveRef.current?.requestUpdate();
                        dotsPrimitiveRef.current?.requestUpdate();
                    }
                }, minGapMs - elapsed);
            }
        };

        const unsub = subscribeLiveTradeBatch(symbol, exchange, (ticks) => {
            const arr = bubblesRef.current;
            const nowMs = Date.now();
            const thermal = isThermalGuardActive();
            const maxBubbles = thermal ? 120 : 260;
            for (let i = 0; i < ticks.length; i++) {
                const t = ticks[i];
                const px = Number(t.price);
                const vol = Number(t.quantity ?? t.volume ?? 0);
                if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(vol) || vol <= 0) continue;
                const tsMs = t.timestamp && t.timestamp > 0 ? t.timestamp : nowMs;
                const notional = px * vol;
                const cnt = Math.max(1, Math.round(Number((t as any).tradeCount || (t as any).count || 1)));
                const isBuy = t.side ? t.side === 'buy' : !t.isBuyerMaker;
                const prev = arr.length > 0 ? arr[arr.length - 1] : null;
                // Coalesce burst market sweeps of same direction within 450ms into one clean VWAP Whale Bubble
                if (prev && prev.isBuy === isBuy && Math.abs(tsMs - prev.tsMs) <= 450) {
                    const totalVol = prev.volume + vol;
                    const totalNotional = prev.notional + notional;
                    prev.price = totalNotional / Math.max(totalVol, 1e-12);
                    prev.volume = totalVol;
                    prev.notional = totalNotional;
                    prev.tradeCount += cnt;
                    prev.tsMs = tsMs;
                } else {
                    arr.push({
                        tsMs,
                        price: px,
                        volume: vol,
                        notional,
                        tradeCount: cnt,
                        isBuy,
                    });
                }
            }
            const cutoff = nowMs - 300000; // Keep up to 5 minutes of bubbles
            while (arr.length > 0 && arr[0].tsMs < cutoff) {
                arr.shift();
            }
            // When over maxBubbles, evict small sub-$10K retail bubbles first so Whale Dots remain intact
            if (arr.length > maxBubbles) {
                const keepWhaleFloor = Math.max(10000, minDotNotionalRef.current || 0);
                for (let idx = 0; idx < arr.length && arr.length > maxBubbles; ) {
                    if (arr[idx].notional < keepWhaleFloor) {
                        arr.splice(idx, 1);
                    } else {
                        idx++;
                    }
                }
                while (arr.length > maxBubbles) {
                    arr.shift();
                }
            }
            scheduleSafeRepaint();
            // Schedule a single post-window cleanup repaint so Absorption Halos fade cleanly in quiet markets
            if (absorptionHaloRef.current && typeof window !== 'undefined') {
                if (haloDecayTimerRef.current !== null) {
                    window.clearTimeout(haloDecayTimerRef.current);
                }
                haloDecayTimerRef.current = window.setTimeout(() => {
                    haloDecayTimerRef.current = null;
                    if (typeof document === 'undefined' || !document.hidden) {
                        dotsPrimitiveRef.current?.requestUpdate();
                    }
                }, 12200);
            }
        });
        return () => {
            if (repaintTimer !== null && typeof window !== 'undefined') {
                window.clearTimeout(repaintTimer);
            }
            unsub();
        };
    }, [symbol, exchange, showVolumeDots, absorptionHalo]);

    // Initialize offscreen WebGL2 GPU instanced quad pipeline (Desktop only; Mobile/Tablet Thermal Guard
    // renders directly onto Lightweight Charts' 2D canvas to avoid WebGL2->2D texture readbacks & GPU heat).
    useEffect(() => {
        if (renderEngine !== 'webgl2' || isThermalGuardActive()) {
            glStateRef.current = null;
            setGlReady(false);
            return;
        }
        const canvas = glCanvasRef.current || document.createElement('canvas');
        glCanvasRef.current = canvas;
        const gl = canvas.getContext('webgl2', {
            alpha: true,
            antialias: false,
            premultipliedAlpha: true,
        });
        if (!gl) {
            onFallback2D?.();
            return;
        }

        const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
        if (!vs || !fs) {
            onFallback2D?.();
            return;
        }
        const program = gl.createProgram();
        if (!program) {
            onFallback2D?.();
            return;
        }
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.deleteProgram(program);
            onFallback2D?.();
            return;
        }

        const vao = gl.createVertexArray();
        const unitBuf = gl.createBuffer();
        const rectBuf = gl.createBuffer();
        const colorBuf = gl.createBuffer();
        if (!vao || !unitBuf || !rectBuf || !colorBuf) {
            onFallback2D?.();
            return;
        }

        gl.bindVertexArray(vao);

        gl.bindBuffer(gl.ARRAY_BUFFER, unitBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
        const unitLoc = gl.getAttribLocation(program, 'a_unitPos');
        gl.enableVertexAttribArray(unitLoc);
        gl.vertexAttribPointer(unitLoc, 2, gl.FLOAT, false, 0, 0);

        const initialCap = 4096;
        gl.bindBuffer(gl.ARRAY_BUFFER, rectBuf);
        gl.bufferData(gl.ARRAY_BUFFER, initialCap * 4 * 4, gl.DYNAMIC_DRAW);
        const rectLoc = gl.getAttribLocation(program, 'a_rect');
        gl.enableVertexAttribArray(rectLoc);
        gl.vertexAttribPointer(rectLoc, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(rectLoc, 1);

        gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
        gl.bufferData(gl.ARRAY_BUFFER, initialCap * 4 * 4, gl.DYNAMIC_DRAW);
        const colorLoc = gl.getAttribLocation(program, 'a_color');
        gl.enableVertexAttribArray(colorLoc);
        gl.vertexAttribPointer(colorLoc, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(colorLoc, 1);

        gl.bindVertexArray(null);

        glStateRef.current = {
            gl,
            program,
            vao,
            rectBuf,
            colorBuf,
            resLoc: gl.getUniformLocation(program, 'u_resolution'),
            rectCapacity: initialCap,
            rectData: new Float32Array(initialCap * 4),
            colorData: new Float32Array(initialCap * 4),
        };
        setGlReady(true);

        const handleLost = (e: Event) => {
            e.preventDefault();
            glStateRef.current = null;
            setGlReady(false);
            onFallback2D?.();
        };
        canvas.addEventListener('webglcontextlost', handleLost);

        return () => {
            canvas.removeEventListener('webglcontextlost', handleLost);
            gl.deleteBuffer(unitBuf);
            gl.deleteBuffer(rectBuf);
            gl.deleteBuffer(colorBuf);
            gl.deleteVertexArray(vao);
            gl.deleteProgram(program);
            glStateRef.current = null;
            setGlReady(false);
        };
    }, [renderEngine, onFallback2D]);

    // Cache P98 normCap across high-frequency price ticks & pan frames when heatmap levels haven't changed
    const normCapCacheRef = useRef<{
        key: string;
        normCap: number;
    }>({ key: '', normCap: 1 });

    /**
     * Executes synchronously INSIDE Lightweight Charts' own pane draw pass (`useMediaCoordinateSpace`),
     * guaranteeing 0-frame / 0-pixel lag during mouse panning, wheel zoom, pinch, and Y-axis auto-scale.
     */
    const drawInsideTarget = useCallback(
        (target: CanvasRenderingTarget2D) => {
            if (!chart || !series) return;
            target.useMediaCoordinateSpace((scope) => {
                const ctx = scope.context;
                const cssW = scope.mediaSize.width;
                const cssH = scope.mediaSize.height;
                if (cssW <= 0 || cssH <= 0) return;

                const timeScale = chart.timeScale();
                const logicalRange = timeScale.getVisibleLogicalRange();
                if (!logicalRange) return;

                const thermal = isThermalGuardActive();
                const points = dataRef.current;
                const activeMode = modeRef.current;
                const activePalette = paletteRef.current;
                const activeHistoryMode = historyModeRef.current;
                const userOpacity = Math.min(1.0, Math.max(0.2, opacityRef.current || 0.78));
                const showPulled = Boolean(showPulledRef.current);
                const dark = isDarkRef.current;
                const timeWidth = cssW;
                const visibleBars = Math.max(1, logicalRange.to - logicalRange.from);
                const barSpacing = timeWidth / visibleBars;

                const visiblePoints: { pt: HeatmapDataPoint; x: number }[] = [];

                if (points && points.length > 0) {
                    for (let i = 0; i < points.length; i++) {
                        const pt = points[i];
                        const x = timeScale.timeToCoordinate(pt.time as any);
                        if (x === null || x < -barSpacing * 2 || x > timeWidth + barSpacing * 2) continue;
                        visiblePoints.push({ pt, x });
                    }
                }

                // Calibrate P98 normalization strictly from the active display window (Live / Fade / Full)
                const maxFadeBars = thermal ? 28 : 48;
                const normStartIdx =
                    activeHistoryMode === 'live'
                        ? Math.max(0, visiblePoints.length - 1)
                        : activeHistoryMode === 'fade'
                          ? Math.max(0, visiblePoints.length - maxFadeBars)
                          : 0;
                const slices = activeMode === 'bookmap' ? bookmapSlicesRef.current : [];
                const liveBookLvs = liveLevelsRef.current || [];

                const lastVisTime = visiblePoints.length > 0 ? visiblePoints[visiblePoints.length - 1].pt.time : 0;
                const firstVisTime = visiblePoints.length > normStartIdx ? visiblePoints[normStartIdx].pt.time : 0;
                const lastVisLen = visiblePoints.length > 0 ? visiblePoints[visiblePoints.length - 1].pt.levels.length : 0;
                const normKey = `${points?.length || 0}:${firstVisTime}:${lastVisTime}:${lastVisLen}:${slices.length}:${liveBookLvs.length}:${liveBookLvs[0]?.volume || 0}:${activeHistoryMode}`;

                let normCap = normCapCacheRef.current.normCap;
                if (normCapCacheRef.current.key !== normKey) {
                    const allVols: number[] = [];
                    for (let i = normStartIdx; i < visiblePoints.length; i++) {
                        const lvs = visiblePoints[i].pt.levels;
                        for (let j = 0; j < lvs.length; j++) {
                            if (lvs[j].volume > 0) allVols.push(lvs[j].volume);
                        }
                    }
                    for (let s = 0; s < slices.length; s++) {
                        for (let j = 0; j < slices[s].levels.length; j++) {
                            const v = slices[s].levels[j].volume;
                            if (v > 0) allVols.push(v);
                        }
                    }
                    for (let j = 0; j < liveBookLvs.length; j++) {
                        if (liveBookLvs[j].volume > 0) allVols.push(liveBookLvs[j].volume);
                    }
                    if (allVols.length === 0) return;
                    allVols.sort((a, b) => a - b);
                    const p98Idx = Math.min(allVols.length - 1, Math.floor(allVols.length * 0.98));
                    normCap = Math.max(allVols[p98Idx], allVols[allVols.length - 1] * 0.25, 1e-9);
                    normCapCacheRef.current = { key: normKey, normCap };
                } else if (visiblePoints.length === 0 && slices.length === 0 && liveBookLvs.length === 0) {
                    return;
                }

                const sampleLv =
                    visiblePoints.length > 0
                        ? visiblePoints[visiblePoints.length - 1].pt.levels
                        : slices.length > 0
                          ? slices[slices.length - 1].levels
                          : liveBookLvs;
                let effBucket =
                    (visiblePoints.length > 0 ? visiblePoints[visiblePoints.length - 1].pt.bucketSize : 0) ||
                    bucketRef.current ||
                    0;
                if (effBucket <= 0 && sampleLv.length >= 2) {
                    const midIdx = Math.floor(sampleLv.length / 2);
                    const diff = Math.abs(sampleLv[midIdx].price - sampleLv[Math.max(0, midIdx - 1)].price);
                    if (diff > 0) effBucket = diff;
                }

                // Measure true pixel distance per raw bucket near mid-sample (works in linear & log scales)
                let rawBucketPx = 5;
                if (effBucket > 0 && sampleLv.length > 0) {
                    const refPx = sampleLv[Math.floor(sampleLv.length / 2)].price;
                    const y1 = series.priceToCoordinate(refPx);
                    const y2 = series.priceToCoordinate(refPx + effBucket);
                    if (y1 !== null && y2 !== null) {
                        rawBucketPx = Math.max(0.35, Math.abs(y1 - y2));
                    }
                }

                // Coalesce adjacent price buckets dynamically when zoomed out (< 4.5px per bucket)
                const mergeFactor = rawBucketPx < 4.5 ? Math.max(1, Math.ceil(4.5 / rawBucketPx)) : 1;
                const renderStep = effBucket > 0 ? effBucket * mergeFactor : 0;
                const cellHeight = Math.max(3.5, Math.min(28, rawBucketPx * mergeFactor * 0.92));

                const barWidth = Math.max(2, barSpacing * 0.94);
                const baseCutoff = Math.max(0.02, Math.min(0.75, (minIntensityRef.current ?? 18) / 100));
                const zoomPenalty = barSpacing < 2.5 ? 0.14 : barSpacing < 5 ? 0.06 : 0;
                const minIntensity = Math.min(0.8, baseCutoff + zoomPenalty);
                const rawMaxLevels = barSpacing < 3 ? 8 : barSpacing < 6 ? 12 : barSpacing < 12 ? 18 : 28;
                const maxLevelsPerCol = thermal ? Math.min(14, rawMaxLevels) : rawMaxLevels;

                // Coalesce raw levels into non-overlapping zoom-aware bands & keep top-N strongest per column
                const coalesceLevels = (
                    rawLevels: HeatmapLevel[],
                    capN: number,
                    cutoffOverride?: number
                ): HeatmapLevel[] => {
                    if (!rawLevels || rawLevels.length === 0) return [];
                    let source = rawLevels;
                    if (mergeFactor > 1 && renderStep > 0) {
                        const grouped = new Map<
                            string,
                            {
                                price: number;
                                volume: number;
                                notional: number;
                                type: 'bid' | 'ask';
                                peakVolume: number;
                                pulledDelta: number;
                            }
                        >();
                        for (let j = 0; j < rawLevels.length; j++) {
                            const lv = rawLevels[j];
                            if (lv.volume <= 0) continue;
                            const snapped = Math.round(lv.price / renderStep) * renderStep;
                            const key = `${lv.type}:${snapped.toFixed(8)}`;
                            const ex = grouped.get(key);
                            const notVal = lv.notional || lv.price * lv.volume;
                            if (ex) {
                                // Keep grid-aligned snapped price so adjacent coalesced bands never overlap vertically
                                ex.volume += lv.volume;
                                ex.notional += notVal;
                                if (lv.peakVolume && lv.peakVolume > ex.peakVolume) ex.peakVolume = lv.peakVolume;
                                if (lv.pulledDelta && lv.pulledDelta < ex.pulledDelta) ex.pulledDelta = lv.pulledDelta;
                            } else {
                                grouped.set(key, {
                                    price: snapped,
                                    volume: lv.volume,
                                    notional: notVal,
                                    type: lv.type,
                                    peakVolume: lv.peakVolume || 0,
                                    pulledDelta: lv.pulledDelta || 0,
                                });
                            }
                        }
                        source = Array.from(grouped.values());
                    }

                    // Effective cap scales proportionally to merged bin count so zoom-out stays clean
                    const effCap = normCap * (mergeFactor > 1 ? Math.pow(mergeFactor, 0.78) : 1);
                    const effCutoff = cutoffOverride !== undefined ? cutoffOverride : minIntensity;
                    const filtered: HeatmapLevel[] = [];
                    for (let j = 0; j < source.length; j++) {
                        const lv = source[j];
                        if (lv.volume / effCap >= effCutoff) {
                            filtered.push(lv);
                        }
                    }
                    if (filtered.length > capN) {
                        filtered.sort((a, b) => b.volume - a.volume);
                        return filtered.slice(0, capN);
                    }
                    return filtered;
                };
                const effNormCap = normCap * (mergeFactor > 1 ? Math.pow(mergeFactor, 0.78) : 1);

                const glState = engineRef.current === 'webgl2' && !thermal ? glStateRef.current : null;
                const glCanvas = glCanvasRef.current;
                if (glState && glCanvas) {
                    const dpr = Math.min(window.devicePixelRatio || 1, 2);
                    const targetW = Math.round(cssW * dpr);
                    const targetH = Math.round(cssH * dpr);
                    if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
                        glCanvas.width = targetW;
                        glCanvas.height = targetH;
                    }
                    const { gl } = glState;
                    gl.viewport(0, 0, targetW, targetH);
                    gl.clearColor(0, 0, 0, 0);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                }

                let quadCount = 0;
                const pushQuad = (qx: number, qy: number, qw: number, qh: number, rgba: [number, number, number, number]) => {
                    if (glState) {
                        if (quadCount >= glState.rectCapacity) {
                            const nextCap = glState.rectCapacity * 2;
                            const nextRects = new Float32Array(nextCap * 4);
                            const nextColors = new Float32Array(nextCap * 4);
                            nextRects.set(glState.rectData);
                            nextColors.set(glState.colorData);
                            glState.rectData = nextRects;
                            glState.colorData = nextColors;
                            glState.rectCapacity = nextCap;
                            const { gl } = glState;
                            gl.bindBuffer(gl.ARRAY_BUFFER, glState.rectBuf);
                            gl.bufferData(gl.ARRAY_BUFFER, nextCap * 4 * 4, gl.DYNAMIC_DRAW);
                            gl.bindBuffer(gl.ARRAY_BUFFER, glState.colorBuf);
                            gl.bufferData(gl.ARRAY_BUFFER, nextCap * 4 * 4, gl.DYNAMIC_DRAW);
                        }
                        const off = quadCount * 4;
                        glState.rectData[off] = qx;
                        glState.rectData[off + 1] = qy;
                        glState.rectData[off + 2] = qw;
                        glState.rectData[off + 3] = qh;
                        glState.colorData[off] = rgba[0];
                        glState.colorData[off + 1] = rgba[1];
                        glState.colorData[off + 2] = rgba[2];
                        glState.colorData[off + 3] = rgba[3];
                        quadCount++;
                    } else {
                        ctx.fillStyle = `rgba(${Math.round(rgba[0] * 255)}, ${Math.round(rgba[1] * 255)}, ${Math.round(
                            rgba[2] * 255
                        )}, ${rgba[3].toFixed(3)})`;
                        ctx.fillRect(qx, qy, qw, qh);
                    }
                };

                const pulledBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

                // 1. Candle-aligned historical + live heatmap cells (respects History Mode: Live / Fade / Full)
                if (activeHistoryMode !== 'live' && visiblePoints.length > 0) {
                    const startHistIdx =
                        activeHistoryMode === 'fade' ? Math.max(0, visiblePoints.length - maxFadeBars) : 0;
                    const spanCount = Math.max(1, visiblePoints.length - 1 - startHistIdx);

                    for (let i = startHistIdx; i < visiblePoints.length; i++) {
                        const { pt, x } = visiblePoints[i];
                        const drawX = Math.floor(x - barWidth / 2);
                        const drawW = Math.ceil(barWidth);

                        // Smooth quadratic age fade in 'fade' mode so recent walls pop and old bars stay quiet
                        const ageFrac = activeHistoryMode === 'fade' ? (i - startHistIdx) / spanCount : 1.0;
                        const colOpacity =
                            activeHistoryMode === 'fade'
                                ? userOpacity * (0.22 + 0.78 * Math.pow(ageFrac, 1.35))
                                : userOpacity;

                        const cols = coalesceLevels(pt.levels, maxLevelsPerCol);
                        for (let j = 0; j < cols.length; j++) {
                            const lv = cols[j];
                            const intensity = Math.min(1, lv.volume / effNormCap);
                            const y = series.priceToCoordinate(lv.price);
                            if (y === null || y < -cellHeight || y > cssH + cellHeight) continue;
                            const cellY = Math.floor(y - cellHeight / 2);
                            const cellH = Math.ceil(cellHeight);

                            if (intensity >= minIntensity) {
                                const curved = Math.pow(intensity, 0.82);
                                pushQuad(
                                    drawX,
                                    cellY,
                                    drawW,
                                    cellH,
                                    getRgbaTuple(curved, lv.type, activePalette, dark, colOpacity)
                                );
                            }

                            if (
                                showPulled &&
                                lv.peakVolume &&
                                lv.pulledDelta &&
                                lv.peakVolume >= effNormCap * 0.55 &&
                                lv.pulledDelta < -lv.peakVolume * 0.45 &&
                                barWidth >= 4
                            ) {
                                pulledBoxes.push({
                                    x: drawX + 0.5,
                                    y: cellY + 0.5,
                                    w: Math.max(1, drawW - 1),
                                    h: Math.max(1, cellH - 1),
                                });
                            }
                        }
                    }
                } else if (activeHistoryMode === 'live' && visiblePoints.length > 0) {
                    // Live Only mode: render ONLY the latest live candle column softly behind the live bar
                    const { pt, x } = visiblePoints[visiblePoints.length - 1];
                    const drawX = Math.floor(x - barWidth / 2);
                    const drawW = Math.ceil(barWidth);
                    const cols = coalesceLevels(pt.levels, maxLevelsPerCol);
                    for (let j = 0; j < cols.length; j++) {
                        const lv = cols[j];
                        const intensity = Math.min(1, lv.volume / effNormCap);
                        const y = series.priceToCoordinate(lv.price);
                        if (y === null || y < -cellHeight || y > cssH + cellHeight) continue;
                        const cellY = Math.floor(y - cellHeight / 2);
                        const cellH = Math.ceil(cellHeight);
                        if (intensity >= minIntensity) {
                            const curved = Math.pow(intensity, 0.82);
                            pushQuad(
                                drawX,
                                cellY,
                                drawW,
                                cellH,
                                getRgbaTuple(curved, lv.type, activePalette, dark, userOpacity)
                            );
                        }
                        if (
                            showPulled &&
                            lv.peakVolume &&
                            lv.pulledDelta &&
                            lv.peakVolume >= effNormCap * 0.55 &&
                            lv.pulledDelta < -lv.peakVolume * 0.45 &&
                            barWidth >= 4
                        ) {
                            pulledBoxes.push({
                                x: drawX + 0.5,
                                y: cellY + 0.5,
                                w: Math.max(1, drawW - 1),
                                h: Math.max(1, cellH - 1),
                            });
                        }
                    }
                }

                // 2. Continuous Sub-Second Bookmap Ribbon OR Candle-Mode Mini Live Ribbon
                const ladderRight = timeWidth - 2;
                const latestVis = visiblePoints.length > 0 ? visiblePoints[visiblePoints.length - 1] : null;
                const latestBarRight = latestVis ? latestVis.x + barWidth / 2 : 0;
                const ladderMaxWidth = Math.min(72, Math.max(28, timeWidth * 0.085));
                let stripStart = 0;
                let stripW = 0;

                if (activeMode === 'bookmap' && slices.length > 0) {
                    stripStart = latestVis
                        ? Math.min(ladderRight - 90, Math.max(timeWidth * 0.52, latestVis.x + barWidth / 2 + 2))
                        : timeWidth * 0.55;
                    stripW = Math.max(60, ladderRight - 56 - stripStart);
                    const sliceW = Math.max(2, stripW / slices.length);

                    for (let s = 0; s < slices.length; s++) {
                        const sx = stripStart + s * sliceW;
                        const lvs = coalesceLevels(slices[s].levels, maxLevelsPerCol);
                        for (let j = 0; j < lvs.length; j++) {
                            const lv = lvs[j];
                            const intensity = Math.min(1, lv.volume / effNormCap);
                            if (intensity < minIntensity) continue;
                            const y = series.priceToCoordinate(lv.price);
                            if (y === null || y < -cellHeight || y > cssH + cellHeight) continue;
                            const curved = Math.pow(intensity, 0.82);
                            pushQuad(
                                sx,
                                Math.floor(y - cellHeight / 2),
                                Math.ceil(sliceW + 0.5),
                                Math.ceil(cellHeight),
                                getRgbaTuple(curved, lv.type, activePalette, dark, userOpacity)
                            );
                        }
                    }
                } else if (
                    activeMode === 'candle' &&
                    miniRibbonRef.current &&
                    candleMiniSlicesRef.current.length > 1 &&
                    ladderRight - latestBarRight > ladderMaxWidth + 46
                ) {
                    // Compact 38px-46px live scrolling L2 tape immediately left of the resting ladder (zero candle overlap)
                    const miniSlices = candleMiniSlicesRef.current;
                    stripW = Math.min(46, Math.max(28, Math.floor((ladderRight - latestBarRight - ladderMaxWidth) * 0.45)));
                    stripStart = ladderRight - ladderMaxWidth - stripW - 6;
                    const sliceW = Math.max(1.5, stripW / miniSlices.length);
                    for (let s = 0; s < miniSlices.length; s++) {
                        const sx = stripStart + s * sliceW;
                        const ageOp = userOpacity * (0.32 + 0.68 * (s / Math.max(1, miniSlices.length - 1)));
                        const lvs = coalesceLevels(miniSlices[s].levels, Math.min(14, maxLevelsPerCol));
                        for (let j = 0; j < lvs.length; j++) {
                            const lv = lvs[j];
                            const intensity = Math.min(1, lv.volume / effNormCap);
                            if (intensity < minIntensity) continue;
                            const y = series.priceToCoordinate(lv.price);
                            if (y === null || y < -cellHeight || y > cssH + cellHeight) continue;
                            const curved = Math.pow(intensity, 0.82);
                            pushQuad(
                                sx,
                                Math.floor(y - cellHeight / 2),
                                Math.ceil(sliceW + 0.4),
                                Math.ceil(cellHeight),
                                getRgbaTuple(curved, lv.type, activePalette, dark, ageOp)
                            );
                        }
                    }
                }

                // 3. Live Right-Edge Resting Liquidity Ladder quads
                const rawLadderLevels =
                    slices.length > 0
                        ? slices[slices.length - 1].levels
                        : liveLevelsRef.current && liveLevelsRef.current.length > 0
                          ? liveLevelsRef.current
                          : latestVis
                            ? latestVis.pt.levels
                            : [];
                const ladderLevels = coalesceLevels(rawLadderLevels, thermal ? 22 : 36);
                const labelCandidates: Array<{
                    y: number;
                    intensity: number;
                    notional: number;
                    type: 'bid' | 'ask';
                    distPct?: number;
                }> = [];

                if (ladderLevels.length > 0 && ladderRight > latestBarRight + 4) {
                    for (let j = 0; j < ladderLevels.length; j++) {
                        const lv = ladderLevels[j];
                        const intensity = Math.min(1, lv.volume / effNormCap);
                        if (intensity < Math.max(0.08, minIntensity * 0.75)) continue;
                        const y = series.priceToCoordinate(lv.price);
                        if (y === null || y < 8 || y > cssH - 8) continue;
                        const w = Math.max(3, Math.pow(intensity, 0.78) * ladderMaxWidth);
                        const rx = ladderRight - w;
                        const ry = Math.floor(y - Math.max(2, cellHeight * 0.42));
                        const rh = Math.max(3, Math.ceil(cellHeight * 0.84));
                        pushQuad(
                            rx,
                            ry,
                            w,
                            rh,
                            getRgbaTuple(
                                Math.min(1, Math.pow(intensity, 0.72) + 0.12),
                                lv.type,
                                activePalette,
                                dark,
                                Math.min(1.0, userOpacity + 0.12)
                            )
                        );

                        if (intensity >= 0.64 && cellHeight >= 4.0) {
                            labelCandidates.push({
                                y,
                                intensity,
                                notional: lv.notional || lv.price * lv.volume,
                                type: lv.type,
                            });
                        }
                    }
                }

                // Execute WebGL2 GPU instanced draw and composite synchronously into Lightweight Charts pane!
                if (glState && glCanvas && quadCount > 0) {
                    const { gl, program, vao, rectBuf, colorBuf, resLoc, rectData, colorData } = glState;
                    gl.useProgram(program);
                    gl.enable(gl.BLEND);
                    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                    gl.uniform2f(resLoc, cssW, cssH);

                    gl.bindVertexArray(vao);
                    gl.bindBuffer(gl.ARRAY_BUFFER, rectBuf);
                    gl.bufferSubData(gl.ARRAY_BUFFER, 0, rectData.subarray(0, quadCount * 4));
                    gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
                    gl.bufferSubData(gl.ARRAY_BUFFER, 0, colorData.subarray(0, quadCount * 4));
                    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, quadCount);
                    gl.bindVertexArray(null);

                    ctx.drawImage(glCanvas, 0, 0, cssW, cssH);
                }

                // 3B. Cumulative Depth Silhouette behind right-edge ladder (Bookmap/TradingLite mountain profile)
                const domStats = computeBidAskDominance(rawLadderLevels);
                const refMidPrice =
                    domStats && domStats.bestBid > 0 && domStats.bestAsk > 0
                        ? (domStats.bestBid + domStats.bestAsk) / 2
                        : sampleLv.length > 0
                          ? sampleLv[Math.floor(sampleLv.length / 2)].price
                          : 0;

                const depthCurveLevels = coalesceLevels(rawLadderLevels, 64, 0.02);
                if (depthCurveRef.current && depthCurveLevels.length >= 4 && ladderRight > latestBarRight + 10) {
                    const drawDepthSide = (side: 'bid' | 'ask') => {
                        const sideLvs = depthCurveLevels
                            .filter((lv) => lv.type === side && lv.volume > 0)
                            .sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
                        if (sideLvs.length < 2) return;

                        let cumVol = 0;
                        const pts: Array<{ x: number; y: number }> = [];
                        const maxCum = sideLvs.reduce((acc, l) => acc + l.volume, 0);
                        if (maxCum <= 0) return;

                        for (let i = 0; i < sideLvs.length; i++) {
                            const y = series.priceToCoordinate(sideLvs[i].price);
                            if (y === null || y < 4 || y > cssH - 4) continue;
                            cumVol += sideLvs[i].volume;
                            const frac = Math.min(1, cumVol / maxCum);
                            const x = ladderRight - frac * (ladderMaxWidth * 1.12);
                            pts.push({ x, y });
                        }
                        if (pts.length < 2) return;

                        ctx.save();
                        ctx.beginPath();
                        ctx.moveTo(ladderRight, pts[0].y);
                        for (let i = 0; i < pts.length; i++) {
                            ctx.lineTo(pts[i].x, pts[i].y);
                        }
                        ctx.lineTo(ladderRight, pts[pts.length - 1].y);
                        ctx.closePath();

                        const fillCol =
                            side === 'bid'
                                ? (dark ? 'rgba(16, 185, 129, 0.11)' : 'rgba(5, 150, 105, 0.09)')
                                : (dark ? 'rgba(244, 63, 94, 0.11)' : 'rgba(225, 29, 72, 0.09)');
                        const strokeCol =
                            side === 'bid'
                                ? (dark ? 'rgba(52, 211, 153, 0.42)' : 'rgba(5, 150, 105, 0.45)')
                                : (dark ? 'rgba(251, 113, 133, 0.42)' : 'rgba(225, 29, 72, 0.45)');

                        ctx.fillStyle = fillCol;
                        ctx.fill();
                        ctx.beginPath();
                        ctx.moveTo(pts[0].x, pts[0].y);
                        for (let i = 1; i < pts.length; i++) {
                            ctx.lineTo(pts[i].x, pts[i].y);
                        }
                        ctx.strokeStyle = strokeCol;
                        ctx.lineWidth = 1.1;
                        ctx.stroke();
                        ctx.restore();
                    };

                    drawDepthSide('bid');
                    drawDepthSide('ask');
                }

                // 3C. Top-2 Bid / Top-2 Ask Whale Wall Laser Rays + % Distance
                if (whaleRaysRef.current && ladderLevels.length > 0 && ladderRight > latestBarRight + 16) {
                    const rays = selectTopWhaleRays(ladderLevels, effNormCap, refMidPrice);
                    const rayStartX = Math.max(0, latestBarRight + 4);
                    for (let r = 0; r < rays.length; r++) {
                        const ray = rays[r];
                        const ry = series.priceToCoordinate(ray.price);
                        if (ry === null || ry < 10 || ry > cssH - 10) continue;

                        ctx.save();
                        ctx.setLineDash([3, 4]);
                        ctx.strokeStyle =
                            ray.type === 'bid'
                                ? (dark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(5, 150, 105, 0.28)')
                                : (dark ? 'rgba(251, 113, 133, 0.28)' : 'rgba(225, 29, 72, 0.28)');
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(rayStartX, ry);
                        ctx.lineTo(ladderRight - 4, ry);
                        ctx.stroke();
                        ctx.restore();

                        // Enrich matching right-edge label candidate with exact % distance
                        const existingCand = labelCandidates.find((c) => Math.abs(c.y - ry) < 10);
                        if (existingCand) {
                            existingCand.distPct = ray.distPct;
                        } else {
                            labelCandidates.push({
                                y: ry,
                                intensity: Math.max(0.65, ray.intensity),
                                notional: ray.notional,
                                type: ray.type,
                                distPct: ray.distPct,
                            });
                        }
                    }
                }

                // 3D. Live Order Pulse (+Added Glow / -Pulled Ghost Trail + Delta Tags)
                const occupiedRightYs: number[] = [];
                if (livePulseRef.current && ladderRight > latestBarRight + 8) {
                    const pulses = pulseTrackerRef.current.getActivePulses(Date.now());
                    const placedPulseYs: number[] = [];
                    for (let p = 0; p < pulses.length; p++) {
                        const pl = pulses[p];
                        const py = series.priceToCoordinate(pl.price);
                        if (py === null || py < 34 || py > cssH - 8) continue;
                        const fade = 1 - pl.ageFrac;
                        const pw = Math.min(ladderMaxWidth, Math.max(14, (pl.notional / Math.max(effNormCap * refMidPrice, 1)) * ladderMaxWidth * 0.7));
                        const rx = ladderRight - pw;
                        const ry = Math.floor(py - Math.max(2.5, cellHeight * 0.45));
                        const rh = Math.max(4, Math.ceil(cellHeight * 0.9));

                        ctx.save();
                        if (pl.kind === 'added') {
                            ctx.strokeStyle =
                                pl.type === 'bid'
                                    ? `rgba(110, 231, 183, ${(0.88 * fade).toFixed(2)})`
                                    : `rgba(253, 224, 71, ${(0.88 * fade).toFixed(2)})`;
                            ctx.lineWidth = 1.6;
                            ctx.strokeRect(rx, ry, pw, rh);
                        } else {
                            ctx.setLineDash([2, 2]);
                            ctx.strokeStyle = `rgba(244, 114, 182, ${(0.78 * fade).toFixed(2)})`;
                            ctx.fillStyle = `rgba(244, 114, 182, ${(0.14 * fade).toFixed(2)})`;
                            ctx.lineWidth = 1.1;
                            ctx.fillRect(rx, ry, pw, rh);
                            ctx.strokeRect(rx, ry, pw, rh);
                        }
                        ctx.restore();

                        // Compact +$Added / -$Pulled tag positioned safely left of whale notional tags
                        if (placedPulseYs.length < 2 && !placedPulseYs.some((y0) => Math.abs(y0 - py) < 15)) {
                            placedPulseYs.push(py);
                            occupiedRightYs.push(py);
                            const sign = pl.kind === 'added' ? '+' : '-';
                            const tag = `${sign}$${formatCompactOrderflowNumber(Math.abs(pl.deltaUsd))}`;
                            ctx.save();
                            ctx.font = 'bold 8.5px monospace';
                            ctx.textAlign = 'right';
                            ctx.textBaseline = 'middle';
                            const tw = ctx.measureText(tag).width;
                            const tx = ladderRight - Math.max(ladderMaxWidth + 8, 96);
                            if (tx - tw > latestBarRight + 4) {
                                ctx.fillStyle = dark ? `rgba(5, 8, 16, ${(0.82 * fade).toFixed(2)})` : `rgba(255, 255, 255, ${(0.9 * fade).toFixed(2)})`;
                                ctx.fillRect(tx - tw - 4, py - 6, tw + 6, 12);
                                ctx.fillStyle =
                                    pl.kind === 'added'
                                        ? (dark ? `rgba(110, 231, 183, ${fade.toFixed(2)})` : `rgba(4, 120, 87, ${fade.toFixed(2)})`)
                                        : (dark ? `rgba(244, 114, 182, ${fade.toFixed(2)})` : `rgba(190, 24, 93, ${fade.toFixed(2)})`);
                                ctx.fillText(tag, tx, py);
                            }
                            ctx.restore();
                        }
                    }
                }

                // 3E. Live Bid/Ask Dominance Gauge Pill + Spread Equilibrium Beam
                if (domGaugeRef.current && domStats && timeWidth > 240 && cssH > 120) {
                    const gaugeW = 114;
                    const gx = ladderRight - gaugeW - 2;
                    const gy = 8;
                    ctx.save();
                    ctx.fillStyle = dark ? 'rgba(7, 11, 20, 0.84)' : 'rgba(255, 255, 255, 0.92)';
                    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.14)';
                    ctx.lineWidth = 1;
                    ctx.fillRect(gx, gy, gaugeW, 20);
                    ctx.strokeRect(gx, gy, gaugeW, 20);

                    ctx.font = 'bold 8px monospace';
                    ctx.textBaseline = 'top';
                    ctx.textAlign = 'left';
                    ctx.fillStyle = dark ? '#34d399' : '#059669';
                    ctx.fillText(`B ${domStats.bidPct}%`, gx + 5, gy + 3);
                    ctx.textAlign = 'right';
                    ctx.fillStyle = dark ? '#fb7185' : '#e11d48';
                    ctx.fillText(`A ${domStats.askPct}%`, gx + gaugeW - 5, gy + 3);

                    const barX = gx + 5;
                    const barY = gy + 14;
                    const barTotalW = gaugeW - 10;
                    const bidW = Math.round((domStats.bidPct / 100) * barTotalW);
                    ctx.fillStyle = '#10b981';
                    ctx.fillRect(barX, barY, bidW, 3);
                    ctx.fillStyle = '#f43f5e';
                    ctx.fillRect(barX + bidW, barY, barTotalW - bidW, 3);
                    ctx.restore();

                    // Spread equilibrium beam between Best Bid & Best Ask on the ladder
                    if (domStats.bestBid > 0 && domStats.bestAsk > domStats.bestBid && ladderRight > latestBarRight + 10) {
                        const yBid = series.priceToCoordinate(domStats.bestBid);
                        const yAsk = series.priceToCoordinate(domStats.bestAsk);
                        if (yBid !== null && yAsk !== null) {
                            const yTop = Math.min(yBid, yAsk);
                            const beamH = Math.max(2, Math.abs(yBid - yAsk));
                            ctx.save();
                            ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(14, 165, 233, 0.12)';
                            ctx.fillRect(ladderRight - ladderMaxWidth, yTop, ladderMaxWidth, beamH);
                            ctx.restore();
                        }
                    }
                }

                // Draw dashed Spoof/Pulled wall outlines on top of heatmap cells
                if (pulledBoxes.length > 0) {
                    ctx.save();
                    ctx.strokeStyle = dark ? 'rgba(244, 114, 182, 0.55)' : 'rgba(219, 39, 119, 0.6)';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([2, 2]);
                    for (let p = 0; p < pulledBoxes.length; p++) {
                        const b = pulledBoxes[p];
                        ctx.strokeRect(b.x, b.y, b.w, b.h);
                    }
                    ctx.restore();
                }

                // Save active layout geometry so the top-layer Dots & Absorption Halo primitive shares exact coordinates
                layoutMetaRef.current = {
                    stripStart,
                    stripW,
                    barWidth,
                    latestBarX: latestVis ? latestVis.x : cssW * 0.78,
                    latestBarSec: latestVis ? Number(latestVis.pt.time) : 0,
                    latestBarRight,
                    ladderRight,
                    effNormCap,
                    effBucket,
                    coalescedLadder: ladderLevels,
                };

                // Draw Right-Edge Notional Tags (+ optional % Distance on Top Whale Rays) with anti-collision
                if (labelCandidates.length > 0) {
                    labelCandidates.sort((a, b) => b.intensity - a.intensity);
                    const placedYs: number[] = [...occupiedRightYs];
                    ctx.font = 'bold 9px monospace';
                    ctx.textAlign = 'right';
                    ctx.textBaseline = 'middle';
                    for (let k = 0; k < labelCandidates.length; k++) {
                        const cand = labelCandidates[k];
                        if (cand.y < 34) continue; // Keep clear of top-right Bid/Ask Dominance Gauge
                        if (placedYs.some((py) => Math.abs(py - cand.y) < 14)) continue;
                        placedYs.push(cand.y);
                        const distStr =
                            cand.distPct !== undefined && Math.abs(cand.distPct) >= 0.01
                                ? ` (${cand.distPct >= 0 ? '+' : ''}${cand.distPct.toFixed(2)}%)`
                                : '';
                        const label = `$${formatCompactOrderflowNumber(cand.notional)}${distStr}`;
                        const tw = ctx.measureText(label).width;
                        ctx.fillStyle = dark ? 'rgba(5, 8, 16, 0.80)' : 'rgba(255, 255, 255, 0.90)';
                        ctx.fillRect(ladderRight - tw - 6, cand.y - 6, tw + 5, 12);
                        ctx.fillStyle =
                            cand.type === 'bid'
                                ? (dark ? '#6ee7b7' : '#047857')
                                : (dark ? '#fde047' : '#b45309');
                        ctx.fillText(label, ladderRight - 3, cand.y);
                    }
                }

                // 4. Intensity Colorbar Legend + Engine Badge
                if (colorbarRef.current && timeWidth > 260 && cssH > 160) {
                    const barX = 10;
                    const barY = cssH - 22;
                    const barW = 76;
                    const barH = 6;
                    ctx.fillStyle = dark ? 'rgba(6, 10, 20, 0.74)' : 'rgba(255, 255, 255, 0.85)';
                    ctx.fillRect(barX - 4, barY - 12, barW + 84, 22);
                    const steps = 16;
                    const stepW = barW / steps;
                    for (let s = 0; s < steps; s++) {
                        const frac = (s + 0.5) / steps;
                        const rgba = getRgbaTuple(frac, frac < 0.5 ? 'bid' : 'ask', activePalette, dark);
                        ctx.fillStyle = `rgba(${Math.round(rgba[0] * 255)}, ${Math.round(rgba[1] * 255)}, ${Math.round(
                            rgba[2] * 255
                        )}, ${rgba[3].toFixed(3)})`;
                        ctx.fillRect(barX + s * stepW, barY, Math.ceil(stepW), barH);
                    }
                    ctx.font = 'bold 8px monospace';
                    ctx.textAlign = 'left';
                    ctx.textBaseline = 'bottom';
                    ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.9)' : 'rgba(51, 65, 85, 0.9)';
                    const engineTag = glState ? 'GPU' : '2D';
                    const modeTag = activeMode === 'bookmap' ? 'BOOKMAP' : activeHistoryMode === 'live' ? 'LIVE' : 'L2';
                    ctx.fillText(`${modeTag}·${engineTag} (P98: ${formatCompactOrderflowNumber(normCap)})`, barX, barY - 2);
                }
            });
        },
        [chart, series]
    );

    /**
     * Foreground layer (`zOrder: 'top'`): draws Bookmap-style Whale Trade Volume Dots & USD labels
     * cleanly ON TOP OF candlesticks while remaining 0-frame locked to chart pan/zoom.
     */
    const drawDotsOverlayTarget = useCallback(
        (target: CanvasRenderingTarget2D) => {
            if (!chart || !series || (!dotsRef.current && !absorptionHaloRef.current) || bubblesRef.current.length === 0) return;
            target.useMediaCoordinateSpace((scope) => {
                const ctx = scope.context;
                const cssW = scope.mediaSize.width;
                const cssH = scope.mediaSize.height;
                if (cssW <= 0 || cssH <= 0) return;

                const timeScale = chart.timeScale();
                const logicalRange = timeScale.getVisibleLogicalRange();
                if (!logicalRange) return;

                const dark = isDarkRef.current;
                const activeMode = modeRef.current;
                const minNotional = minDotNotionalRef.current || 0;
                const bubbles = bubblesRef.current;
                const slices = activeMode === 'bookmap' ? bookmapSlicesRef.current : [];
                const meta = layoutMetaRef.current;
                const barWidth = meta.barWidth > 0 ? meta.barWidth : Math.max(4, (cssW / Math.max(1, logicalRange.to - logicalRange.from)) * 0.96);

                // Smart Absorption Halo Rings when live market trades collide with strong resting walls
                if (absorptionHaloRef.current && meta.ladderRight > meta.latestBarRight + 10) {
                    const liveLadder =
                        meta.coalescedLadder.length > 0
                            ? meta.coalescedLadder
                            : liveLevelsRef.current && liveLevelsRef.current.length > 0
                              ? liveLevelsRef.current
                              : slices.length > 0
                                ? slices[slices.length - 1].levels
                                : [];
                    const halos = findAbsorptionCollisions(
                        bubbles,
                        liveLadder,
                        meta.effNormCap || 1,
                        meta.effBucket || 0,
                        Date.now()
                    );
                    for (let h = 0; h < halos.length; h++) {
                        const hl = halos[h];
                        const hy = series.priceToCoordinate(hl.price);
                        if (hy === null || hy < 12 || hy > cssH - 12) continue;
                        const hx = Math.max(meta.latestBarRight + 8, meta.ladderRight - 22);
                        const fade = 1 - hl.ageFrac;
                        const baseR = 8 + hl.ageFrac * 7;
                        ctx.save();
                        ctx.beginPath();
                        ctx.arc(hx, hy, baseR, 0, Math.PI * 2);
                        ctx.strokeStyle = hl.isBuy
                            ? `rgba(52, 211, 153, ${(0.82 * fade).toFixed(2)})`
                            : `rgba(251, 113, 133, ${(0.82 * fade).toFixed(2)})`;
                        ctx.lineWidth = 1.8;
                        ctx.stroke();

                        ctx.beginPath();
                        ctx.arc(hx, hy, baseR + 4.5, 0, Math.PI * 2);
                        ctx.strokeStyle = `rgba(192, 132, 252, ${(0.55 * fade).toFixed(2)})`;
                        ctx.lineWidth = 1.1;
                        ctx.stroke();
                        ctx.restore();
                    }
                }

                if (!dotsRef.current) return;

                let maxBubbleNotional = Math.max(minNotional, 1);
                for (let b = 0; b < bubbles.length; b++) {
                    if (bubbles[b].notional >= minNotional && bubbles[b].notional > maxBubbleNotional) {
                        maxBubbleNotional = bubbles[b].notional;
                    }
                }

                const ivSec = Math.max(1, intervalToSec(intervalRef.current));
                const minTs = slices.length > 0 ? slices[0].tsMs : Date.now() - 60000;
                const maxTs = slices.length > 0 ? Math.max(slices[slices.length - 1].tsMs, minTs + 1000) : Date.now();
                const placedLabels: Array<{ x: number; y: number }> = [];

                for (let b = 0; b < bubbles.length; b++) {
                    const bub = bubbles[b];
                    if (bub.notional < minNotional) continue;

                    let bx: number | null = null;
                    if (activeMode === 'bookmap' && slices.length > 0 && meta.stripW > 0 && bub.tsMs >= minTs) {
                        const frac = Math.min(1, Math.max(0, (bub.tsMs - minTs) / (maxTs - minTs)));
                        bx = meta.stripStart + frac * meta.stripW;
                    } else {
                        const barSec = alignCandleBucketSec(Math.floor(bub.tsMs / 1000), intervalRef.current);
                        let barX = timeScale.timeToCoordinate(barSec as any);
                        if (barX === null && meta.latestBarSec > 0 && barSec >= meta.latestBarSec) {
                            barX = meta.latestBarX as any;
                        }
                        if (barX !== null) {
                            const subFrac = ((bub.tsMs / 1000 - barSec) / ivSec - 0.5) * 0.6;
                            bx = Number(barX) + subFrac * barWidth;
                        }
                    }

                    if (bx === null || bx < 0 || bx > cssW) continue;
                    const by = series.priceToCoordinate(bub.price);
                    if (by === null || by < 4 || by > cssH - 4) continue;

                    const fracSize = Math.sqrt(Math.min(1, bub.notional / maxBubbleNotional));
                    const r = 3.5 + fracSize * 16.5;
                    const isWhale = bub.notional >= Math.max(25000, maxBubbleNotional * 0.45);

                    if (isWhale) {
                        ctx.beginPath();
                        ctx.arc(bx, by, r + 3, 0, Math.PI * 2);
                        ctx.fillStyle = bub.isBuy ? 'rgba(16, 185, 129, 0.2)' : 'rgba(244, 63, 94, 0.2)';
                        ctx.fill();
                    }

                    ctx.beginPath();
                    ctx.arc(bx, by, r, 0, Math.PI * 2);
                    ctx.fillStyle = bub.isBuy
                        ? (dark ? 'rgba(16, 185, 129, 0.65)' : 'rgba(5, 150, 105, 0.58)')
                        : (dark ? 'rgba(244, 63, 94, 0.65)' : 'rgba(225, 29, 72, 0.58)');
                    ctx.fill();
                    ctx.lineWidth = isWhale ? 1.8 : 1.2;
                    ctx.strokeStyle = bub.isBuy ? '#6ee7b7' : '#fda4af';
                    ctx.stroke();

                    // In-Bubble Dollar Size + Trade Count Label for readable bubbles (anti-collision guarded)
                    if (r >= 9.5) {
                        const collides = placedLabels.some(
                            (p) => Math.abs(p.x - bx!) < 34 && Math.abs(p.y - by) < 16
                        );
                        if (!collides) {
                            placedLabels.push({ x: bx, y: by });
                            const usdTag = `$${formatCompactOrderflowNumber(bub.notional)}`;
                            const countTag = `${bub.tradeCount}t`;
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.strokeStyle = dark ? 'rgba(5, 8, 16, 0.92)' : 'rgba(255, 255, 255, 0.94)';

                            if (r >= 13) {
                                ctx.font = r >= 15 ? '900 9.5px monospace' : '900 8.5px monospace';
                                ctx.lineWidth = 2.6;
                                ctx.strokeText(usdTag, bx, by - 4.2);
                                ctx.fillStyle = dark ? '#ffffff' : '#0f172a';
                                ctx.fillText(usdTag, bx, by - 4.2);

                                ctx.font = 'bold 7.5px monospace';
                                ctx.lineWidth = 2.2;
                                ctx.strokeText(countTag, bx, by + 5.2);
                                ctx.fillStyle = bub.isBuy
                                    ? (dark ? '#a7f3d0' : '#064e3b')
                                    : (dark ? '#fecdd3' : '#881337');
                                ctx.fillText(countTag, bx, by + 5.2);
                            } else {
                                const compactTag = `${usdTag}·${countTag}`;
                                ctx.font = 'bold 7.5px monospace';
                                ctx.lineWidth = 2.4;
                                ctx.strokeText(compactTag, bx, by);
                                ctx.fillStyle = dark ? '#ffffff' : '#0f172a';
                                ctx.fillText(compactTag, bx, by);
                            }
                        }
                    }
                }
            });
        },
        [chart, series]
    );

    // Attach Background Heatmap ('bottom') + Foreground Whale Dots ('top') Sync Primitives to CandlestickSeries
    useEffect(() => {
        if (!chart || !series) return;
        const bgPrimitive = new OrderFlowRenderSyncPrimitive(drawInsideTarget, 'bottom');
        const dotsPrimitive = new OrderFlowRenderSyncPrimitive(drawDotsOverlayTarget, 'top');
        primitiveRef.current = bgPrimitive;
        dotsPrimitiveRef.current = dotsPrimitive;
        series.attachPrimitive(bgPrimitive);
        series.attachPrimitive(dotsPrimitive);
        bgPrimitive.requestUpdate();
        dotsPrimitive.requestUpdate();
        return () => {
            safeDetachPrimitive(chart, series, dotsPrimitive);
            safeDetachPrimitive(chart, series, bgPrimitive);
            primitiveRef.current = null;
            dotsPrimitiveRef.current = null;
        };
    }, [chart, series, drawInsideTarget, drawDotsOverlayTarget]);

    // Trigger Lightweight Charts repaint whenever Heatmap data or UX toggles update (60 FPS frame-capped)
    useEffect(() => {
        requestCappedRepaint();
    }, [
        data,
        bookmapSlices,
        liveLevels,
        bucketSize,
        palette,
        mode,
        renderEngine,
        historyMode,
        minIntensityPct,
        opacity,
        showPulledWalls,
        livePulse,
        depthCurve,
        whaleRays,
        domGauge,
        miniRibbon,
        absorptionHalo,
        showVolumeDots,
        minDotNotionalUsd,
        interval,
        isDark,
        showColorbar,
        glReady,
        requestCappedRepaint,
    ]);

    useEffect(() => {
        return () => {
            if (repaintCapTimerRef.current !== null && typeof window !== 'undefined') {
                window.clearTimeout(repaintCapTimerRef.current);
                repaintCapTimerRef.current = null;
            }
        };
    }, []);

    // Primitive draws directly into Lightweight Charts' pane canvas — zero separate DOM overlay needed!
    return null;
};
