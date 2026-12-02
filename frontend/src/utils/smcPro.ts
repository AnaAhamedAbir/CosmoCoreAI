import type {
    SMCCandle,
    SMCFairValueGap,
    SMCL2Wall,
    SMCOrderBlock,
    SMCResult,
    SMCSettings,
} from './smartMoneyConcepts';
import { calculateSMC, DEFAULT_SMC_SETTINGS } from './smartMoneyConcepts';
import { formatCompactUsd } from './autoFibo';
import { intervalToSeconds } from './indicators';

export interface SmcMagnetZone {
    price: number;
    intensity?: number;
    weight?: number;
}

export interface SmcZoneConfluence {
    wallUsd: number;
    wallSide: 'buy' | 'sell';
    magnetScore: number;
    score: number;
    badgeText: string;
}

export interface SmcBreakerBlock {
    barHigh: number;
    barLow: number;
    startTime: number;
    toTime: number;
    bias: 'bullish' | 'bearish';
    kind: 'BREAKER';
    confluence?: SmcZoneConfluence;
}

export interface SmcInverseFvg {
    top: number;
    bottom: number;
    midpoint: number;
    startTime: number;
    toTime: number;
    bias: 'bullish' | 'bearish';
    confluence?: SmcZoneConfluence;
}

export interface SmcOteZone {
    top: number;
    bottom: number;
    sweetSpot: number;
    bias: 'bullish' | 'bearish';
    startTime: number;
    pdPct: number;
    zoneLabel: 'PREMIUM' | 'EQUILIBRIUM' | 'DISCOUNT';
    inOte: boolean;
}

export interface SmcMtfPoi {
    timeframe: string;
    htfBias: 'bullish' | 'bearish' | 'neutral';
    lastEventLabel: string | null;
    orderBlocks: (SMCOrderBlock & { timeframe: string; confluence?: SmcZoneConfluence })[];
    fairValueGaps: (SMCFairValueGap & { timeframe: string; confluence?: SmcZoneConfluence })[];
}

export interface SmcPoiMatrixRow {
    id: string;
    label: string;
    price: number;
    bandHigh?: number;
    bandLow?: number;
    side: 'bullish' | 'bearish' | 'neutral';
    distPct: number;
    kind: 'OB' | 'BB' | 'FVG' | 'IFVG' | 'HTF' | 'EQ' | 'OTE';
    confluence?: SmcZoneConfluence;
}

export interface SmcHudTelemetry {
    swingBias: 'bullish' | 'bearish' | 'neutral';
    internalBias: 'bullish' | 'bearish' | 'neutral';
    htfBias: 'bullish' | 'bearish' | 'neutral' | null;
    htfTimeframe: string | null;
    htfLastEvent: string | null;
    pdPct: number;
    zoneLabel: 'PREMIUM' | 'EQUILIBRIUM' | 'DISCOUNT';
    inOte: boolean;
    oteZone: SmcOteZone | null;
    currentPrice: number;
    unmitigatedObCount: number;
    breakerCount: number;
    fvgCount: number;
    sweepCount: number;
    trapCount: number;
    lastEvent: {
        label: string;
        bias: 'bullish' | 'bearish';
        price: number;
        time: number;
        isTrap?: boolean;
    } | null;
    poiRows: SmcPoiMatrixRow[];
}

export interface SmcProOverlayData {
    breakers: SmcBreakerBlock[];
    inverseFvgs: SmcInverseFvg[];
    oteZone: SmcOteZone | null;
    mtfPoi: SmcMtfPoi | null;
    obConfluence: Map<string, SmcZoneConfluence>;
    eqConfluence: Map<string, SmcZoneConfluence>;
    telemetry: SmcHudTelemetry;
    showBreakers: boolean;
    showOte: boolean;
    showMtfPoi: boolean;
    fvgExtendUnmitigated: boolean;
}

export interface SmcAlertEvent {
    id: string;
    kind: 'choch' | 'bos' | 'sweep' | 'trap' | 'poi_tap';
    direction: 'up' | 'down';
    title: string;
    price: number;
}

const DEFAULT_SMC_HTF_MAP: Record<string, string> = {
    '1s': '1m',
    '1m': '15m',
    '3m': '15m',
    '5m': '1h',
    '15m': '4h',
    '30m': '4h',
    '1h': '4h',
    '2h': '1d',
    '4h': '1d',
    '1d': '1w',
};

export function getDefaultSmcHtf(chartInterval: string): string {
    return DEFAULT_SMC_HTF_MAP[chartInterval] || '1h';
}

export function resolveSmcHtf(chartInterval: string, setting: string | undefined): string | null {
    const target = !setting || setting === 'auto' ? getDefaultSmcHtf(chartInterval) : setting;
    return intervalToSeconds(target) > intervalToSeconds(chartInterval) ? target : null;
}

export function scoreSmcZoneConfluence(
    low: number,
    high: number,
    bias: 'bullish' | 'bearish' | 'neutral',
    walls: SMCL2Wall[] = [],
    magnetZones: SmcMagnetZone[] = [],
    referencePrice: number = 0
): SmcZoneConfluence | undefined {
    const mid = (low + high) / 2;
    const tol = Math.max((high - low) * 0.25, (referencePrice || mid) * 0.0015);

    let wallUsd = 0;
    let wallSide: 'buy' | 'sell' = bias === 'bearish' ? 'sell' : 'buy';

    for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (!w || !Number.isFinite(w.price) || w.price <= 0) continue;
        if (w.price >= low - tol && w.price <= high + tol) {
            if (bias !== 'neutral') {
                const wantType = bias === 'bullish' ? 'buy' : 'sell';
                if (w.type !== wantType) continue;
            }
            const usd = (w.size || 0) * w.price;
            if (usd > wallUsd) {
                wallUsd = usd;
                wallSide = w.type;
            }
        }
    }

    let magnetScore = 0;
    for (let i = 0; i < magnetZones.length; i++) {
        const m = magnetZones[i];
        if (!m || !Number.isFinite(m.price) || m.price <= 0) continue;
        if (m.price >= low - tol && m.price <= high + tol) {
            const s = m.intensity ?? m.weight ?? 0;
            if (s > magnetScore) magnetScore = s;
        }
    }

    if (wallUsd <= 0 && magnetScore <= 0) return undefined;

    const parts: string[] = [];
    if (wallUsd > 0) parts.push(`${wallSide === 'buy' ? 'BID' : 'ASK'} ${formatCompactUsd(wallUsd)}`);
    if (magnetScore > 0) parts.push('LIQ');

    const wallPts = wallUsd > 0 ? Math.min(60, Math.round(Math.log10(Math.max(1000, wallUsd)) * 10)) : 0;
    const liqPts = magnetScore > 0 ? Math.min(40, Math.round(magnetScore * 0.4)) : 0;

    return {
        wallUsd,
        wallSide,
        magnetScore,
        score: Math.min(100, wallPts + liqPts),
        badgeText: parts.join(' · '),
    };
}

/**
 * Derives unmitigated Breaker Blocks (flipped OBs) and Inverse FVGs (IFVGs)
 * directly from structure events and candle action.
 */
export function detectBreakersAndIfvg(
    candles: SMCCandle[],
    base: SMCResult,
    walls: SMCL2Wall[] = [],
    magnetZones: SmcMagnetZone[] = [],
    currentPrice: number = 0
): { breakers: SmcBreakerBlock[]; inverseFvgs: SmcInverseFvg[] } {
    if (!candles || candles.length < 15) {
        return { breakers: [], inverseFvgs: [] };
    }

    const n = candles.length;
    const lastTime = candles[n - 1].time;
    const breakers: SmcBreakerBlock[] = [];
    const inverseFvgs: SmcInverseFvg[] = [];

    // 1. Derive Breaker Blocks from breached structural OBs (uses unfiltered structure history)
    const structSource = base.rawStructureEvents || base.structureEvents;
    const recentEvents = structSource.slice(-28);
    for (let eIdx = 0; eIdx < recentEvents.length; eIdx++) {
        const ev = recentEvents[eIdx];
        const from = Math.max(0, Math.min(ev.fromIndex, ev.toIndex));
        const to = Math.max(from + 1, Math.min(n - 1, Math.max(ev.fromIndex, ev.toIndex)));
        if (to - from < 1) continue;

        let obIdx = from;
        if (ev.bias === 'bearish') {
            let bestHigh = -Infinity;
            for (let k = from; k < to; k++) {
                if (candles[k].high > bestHigh) {
                    bestHigh = candles[k].high;
                    obIdx = k;
                }
            }
        } else {
            let bestLow = Infinity;
            for (let k = from; k < to; k++) {
                if (candles[k].low < bestLow) {
                    bestLow = candles[k].low;
                    obIdx = k;
                }
            }
        }

        const obC = candles[obIdx];
        if (!obC) continue;
        const obHigh = obC.high;
        const obLow = obC.low;

        // Scan forward after structure break to see if the OB flipped into a Breaker
        let flipIdx = -1;
        for (let k = to + 1; k < n; k++) {
            const c = candles[k];
            if (ev.bias === 'bearish' && c.close > obHigh) {
                flipIdx = k;
                break;
            }
            if (ev.bias === 'bullish' && c.close < obLow) {
                flipIdx = k;
                break;
            }
        }

        if (flipIdx === -1) continue;
        const flippedBias: 'bullish' | 'bearish' = ev.bias === 'bearish' ? 'bullish' : 'bearish';

        // Check if the flipped Breaker itself has already been invalidated later
        let invalidated = false;
        for (let k = flipIdx + 1; k < n; k++) {
            const c = candles[k];
            if (flippedBias === 'bullish' && c.close < obLow) {
                invalidated = true;
                break;
            }
            if (flippedBias === 'bearish' && c.close > obHigh) {
                invalidated = true;
                break;
            }
        }
        if (invalidated) continue;

        const duplicate = breakers.some(b => Math.abs(b.barHigh - obHigh) < obHigh * 0.0005 && b.bias === flippedBias);
        if (!duplicate) {
            breakers.push({
                barHigh: obHigh,
                barLow: obLow,
                startTime: candles[flipIdx].time,
                toTime: lastTime,
                bias: flippedBias,
                kind: 'BREAKER',
                confluence: scoreSmcZoneConfluence(obLow, obHigh, flippedBias, walls, magnetZones, currentPrice),
            });
        }
    }

    // 2. Scan recent 3-bar displacement gaps to capture clean Inverse FVGs (IFVGs)
    const scanStart = Math.max(2, n - 180);
    for (let i = scanStart; i < n - 1; i++) {
        const c0 = candles[i];
        const c1 = candles[i - 1];
        const c2 = candles[i - 2];

        const isBullFvg = c0.low > c2.high && c1.close > c2.high;
        const isBearFvg = c0.high < c2.low && c1.close < c2.low;
        if (!isBullFvg && !isBearFvg) continue;

        const top = isBullFvg ? c0.low : c2.low;
        const bottom = isBullFvg ? c2.high : c0.high;
        if (top <= bottom) continue;

        let flipIdx = -1;
        for (let k = i + 1; k < n; k++) {
            const ck = candles[k];
            if (isBullFvg && ck.close < bottom) {
                flipIdx = k;
                break;
            }
            if (isBearFvg && ck.close > top) {
                flipIdx = k;
                break;
            }
        }
        if (flipIdx === -1) continue;

        const invBias: 'bullish' | 'bearish' = isBullFvg ? 'bearish' : 'bullish';
        let invalidated = false;
        for (let k = flipIdx + 1; k < n; k++) {
            const ck = candles[k];
            if (invBias === 'bullish' && ck.close < bottom) {
                invalidated = true;
                break;
            }
            if (invBias === 'bearish' && ck.close > top) {
                invalidated = true;
                break;
            }
        }
        if (invalidated) continue;

        inverseFvgs.push({
            top,
            bottom,
            midpoint: (top + bottom) / 2,
            startTime: candles[flipIdx].time,
            toTime: lastTime,
            bias: invBias,
            confluence: scoreSmcZoneConfluence(bottom, top, invBias, walls, magnetZones, currentPrice),
        });
    }

    return {
        breakers: breakers.slice(-4),
        inverseFvgs: inverseFvgs.slice(-4),
    };
}

export function computeOteAndDealingRange(
    base: SMCResult,
    currentPrice: number
): SmcOteZone | null {
    const te = base.trailingExtreme;
    if (!te || !Number.isFinite(te.top) || !Number.isFinite(te.bottom) || te.top <= te.bottom) {
        return null;
    }

    const range = te.top - te.bottom;
    const rawPct = currentPrice > 0 ? ((currentPrice - te.bottom) / range) * 100 : 50;
    const pdPct = Math.max(0, Math.min(100, rawPct));
    const zoneLabel: SmcOteZone['zoneLabel'] =
        pdPct >= 52.5 ? 'PREMIUM' : pdPct <= 47.5 ? 'DISCOUNT' : 'EQUILIBRIUM';

    const bias: 'bullish' | 'bearish' = base.swingBias === 'bearish' ? 'bearish' : 'bullish';
    // Bullish retracement into Discount: 0.618 - 0.786 pullback from swing high
    // Bearish retracement into Premium: 0.618 - 0.786 pullback from swing low
    const top = bias === 'bullish' ? te.top - range * 0.618 : te.bottom + range * 0.786;
    const bottom = bias === 'bullish' ? te.top - range * 0.786 : te.bottom + range * 0.618;
    const sweetSpot = bias === 'bullish' ? te.top - range * 0.705 : te.bottom + range * 0.705;
    const inOte = currentPrice > 0 && currentPrice >= bottom && currentPrice <= top;

    return {
        top,
        bottom,
        sweetSpot,
        bias,
        startTime: Math.min(te.lastTopTime, te.lastBottomTime) || te.barTime,
        pdPct,
        zoneLabel,
        inOte,
    };
}

export function computeMtfSmcPoi(
    htfCandles: SMCCandle[] | null | undefined,
    htfLabel: string | null,
    baseSettings: SMCSettings,
    walls: SMCL2Wall[] = [],
    magnetZones: SmcMagnetZone[] = [],
    currentPrice: number = 0
): SmcMtfPoi | null {
    if (!htfCandles || htfCandles.length < 20 || !htfLabel) return null;

    const htfSwingLen = Math.max(8, Math.min(40, Math.round((baseSettings.swingLength || 50) * 0.45)));
    const htfResult = calculateSMC(htfCandles, {
        ...DEFAULT_SMC_SETTINGS,
        swingLength: htfSwingLen,
        showInternals: false,
        showSwing: true,
        showStrongWeakHL: false,
        showInternalOB: false,
        showSwingOB: true,
        swingOBCount: 3,
        showEqualHL: false,
        showFVG: true,
        fvgAutoThreshold: baseSettings.fvgAutoThreshold,
        showPDZones: false,
        obFilter: baseSettings.obFilter,
        obMitigation: baseSettings.obMitigation,
        smcL2Validation: false,
        smcCVDTrap: false,
        smcMicroFVG: false,
        smcSweepDetection: false,
        smcShowSwingPatterns: false,
    });

    const lastEv = htfResult.structureEvents.length > 0
        ? htfResult.structureEvents[htfResult.structureEvents.length - 1]
        : null;

    return {
        timeframe: htfLabel,
        htfBias: htfResult.swingBias,
        lastEventLabel: lastEv ? `${htfLabel} ${lastEv.type} ${lastEv.bias === 'bullish' ? '▲' : '▼'}` : null,
        orderBlocks: htfResult.swingOrderBlocks.slice(0, 3).map(ob => ({
            ...ob,
            timeframe: htfLabel,
            confluence: scoreSmcZoneConfluence(ob.barLow, ob.barHigh, ob.bias, walls, magnetZones, currentPrice),
        })),
        fairValueGaps: htfResult.fairValueGaps.slice(-3).map(fvg => ({
            ...fvg,
            timeframe: htfLabel,
            confluence: scoreSmcZoneConfluence(fvg.bottom, fvg.top, fvg.bias, walls, magnetZones, currentPrice),
        })),
    };
}

export function buildSmcProOverlay(params: {
    candles: SMCCandle[];
    base: SMCResult;
    settings: SMCSettings;
    walls?: SMCL2Wall[];
    magnetZones?: SmcMagnetZone[];
    currentPrice?: number;
    mtfPoi?: SmcMtfPoi | null;
    showBreakers?: boolean;
    showOte?: boolean;
    showMtfPoi?: boolean;
}): SmcProOverlayData {
    const {
        candles,
        base,
        walls = [],
        magnetZones = [],
        currentPrice = 0,
        mtfPoi = null,
        showBreakers = true,
        showOte = true,
        showMtfPoi = false,
    } = params;

    const curPx = currentPrice > 0 ? currentPrice : (candles[candles.length - 1]?.close || 0);
    const { breakers, inverseFvgs } = showBreakers
        ? detectBreakersAndIfvg(candles, base, walls, magnetZones, curPx)
        : { breakers: [], inverseFvgs: [] };

    const oteZone = computeOteAndDealingRange(base, curPx);

    const obConfluence = new Map<string, SmcZoneConfluence>();
    [...base.internalOrderBlocks, ...base.swingOrderBlocks].forEach(ob => {
        const c = scoreSmcZoneConfluence(ob.barLow, ob.barHigh, ob.bias, walls, magnetZones, curPx);
        if (c) {
            obConfluence.set(`${ob.isInternal ? 'int' : 'swg'}:${ob.barTime}:${ob.bias}`, c);
        }
    });

    const eqConfluence = new Map<string, SmcZoneConfluence>();
    base.equalHighsLows.forEach(eq => {
        const tol = eq.level * 0.002;
        const side = eq.type === 'EQH' ? 'bearish' : 'bullish';
        const c = scoreSmcZoneConfluence(eq.level - tol, eq.level + tol, side, walls, magnetZones, curPx);
        if (c) {
            eqConfluence.set(`${eq.type}:${eq.toTime}`, c);
        }
    });

    // Build sorted nearest POI Matrix for Interactive HUD & Alert Checks
    const rows: SmcPoiMatrixRow[] = [];
    const pushRow = (r: Omit<SmcPoiMatrixRow, 'distPct'>) => {
        if (!Number.isFinite(r.price) || r.price <= 0) return;
        const distPct = curPx > 0 ? ((r.price - curPx) / curPx) * 100 : 0;
        rows.push({ ...r, distPct });
    };

    base.swingOrderBlocks.slice(0, 3).forEach(ob => {
        const mid = (ob.barHigh + ob.barLow) / 2;
        pushRow({
            id: `swg-ob-${ob.barTime}`,
            label: `Swing ${ob.bias === 'bullish' ? 'Bull' : 'Bear'} OB`,
            price: mid,
            bandHigh: ob.barHigh,
            bandLow: ob.barLow,
            side: ob.bias,
            kind: 'OB',
            confluence: obConfluence.get(`swg:${ob.barTime}:${ob.bias}`),
        });
    });

    base.internalOrderBlocks.slice(0, 3).forEach(ob => {
        const mid = (ob.barHigh + ob.barLow) / 2;
        pushRow({
            id: `int-ob-${ob.barTime}`,
            label: `Int ${ob.bias === 'bullish' ? 'Bull' : 'Bear'} OB`,
            price: mid,
            bandHigh: ob.barHigh,
            bandLow: ob.barLow,
            side: ob.bias,
            kind: 'OB',
            confluence: obConfluence.get(`int:${ob.barTime}:${ob.bias}`),
        });
    });

    breakers.forEach(b => {
        pushRow({
            id: `bb-${b.startTime}-${b.bias}`,
            label: `Breaker ${b.bias === 'bullish' ? '▲' : '▼'}`,
            price: (b.barHigh + b.barLow) / 2,
            bandHigh: b.barHigh,
            bandLow: b.barLow,
            side: b.bias,
            kind: 'BB',
            confluence: b.confluence,
        });
    });

    inverseFvgs.forEach(inv => {
        pushRow({
            id: `ifvg-${inv.startTime}-${inv.bias}`,
            label: `IFVG ${inv.bias === 'bullish' ? '▲' : '▼'}`,
            price: inv.midpoint,
            bandHigh: inv.top,
            bandLow: inv.bottom,
            side: inv.bias,
            kind: 'IFVG',
            confluence: inv.confluence,
        });
    });

    base.fairValueGaps.slice(-3).forEach(fvg => {
        pushRow({
            id: `fvg-${fvg.startTime}-${fvg.bias}`,
            label: `FVG CE 50% ${fvg.bias === 'bullish' ? '▲' : '▼'}`,
            price: fvg.midpoint,
            bandHigh: fvg.top,
            bandLow: fvg.bottom,
            side: fvg.bias,
            kind: 'FVG',
            confluence: scoreSmcZoneConfluence(fvg.bottom, fvg.top, fvg.bias, walls, magnetZones, curPx),
        });
    });

    if (mtfPoi) {
        mtfPoi.orderBlocks.slice(0, 2).forEach(ob => {
            pushRow({
                id: `htf-ob-${ob.timeframe}-${ob.barTime}`,
                label: `${ob.timeframe} OB ${ob.bias === 'bullish' ? '▲' : '▼'}`,
                price: (ob.barHigh + ob.barLow) / 2,
                bandHigh: ob.barHigh,
                bandLow: ob.barLow,
                side: ob.bias,
                kind: 'HTF',
                confluence: ob.confluence,
            });
        });
    }

    if (showOte && oteZone) {
        pushRow({
            id: `ote-sweet-${oteZone.bias}`,
            label: `OTE 0.705 (${oteZone.bias === 'bullish' ? 'Long' : 'Short'})`,
            price: oteZone.sweetSpot,
            bandHigh: oteZone.top,
            bandLow: oteZone.bottom,
            side: oteZone.bias,
            kind: 'OTE',
        });
    }

    base.equalHighsLows.slice(-2).forEach(eq => {
        pushRow({
            id: `eq-${eq.type}-${eq.toTime}`,
            label: `${eq.type}${eq.isSweep ? ' (SWEPT)' : ''}`,
            price: eq.level,
            side: eq.type === 'EQH' ? 'bearish' : 'bullish',
            kind: 'EQ',
            confluence: eqConfluence.get(`${eq.type}:${eq.toTime}`),
        });
    });

    rows.sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct));

    const structTimeline = base.rawStructureEvents || base.structureEvents;
    const lastEv = structTimeline.length > 0
        ? structTimeline[structTimeline.length - 1]
        : null;

    const telemetry: SmcHudTelemetry = {
        swingBias: base.swingBias,
        internalBias: base.internalBias,
        htfBias: mtfPoi ? mtfPoi.htfBias : null,
        htfTimeframe: mtfPoi ? mtfPoi.timeframe : null,
        htfLastEvent: mtfPoi ? mtfPoi.lastEventLabel : null,
        pdPct: oteZone ? oteZone.pdPct : 50,
        zoneLabel: oteZone ? oteZone.zoneLabel : 'EQUILIBRIUM',
        inOte: oteZone ? oteZone.inOte : false,
        oteZone,
        currentPrice: curPx,
        unmitigatedObCount: base.internalOrderBlocks.length + base.swingOrderBlocks.length,
        breakerCount: breakers.length,
        fvgCount: base.fairValueGaps.length,
        sweepCount: base.equalHighsLows.filter(e => e.isSweep).length,
        trapCount: structTimeline.filter(e => e.isTrap).length,
        lastEvent: lastEv ? {
            label: `${lastEv.isInternal ? 'Int' : 'Swg'} ${lastEv.type}`,
            bias: lastEv.bias,
            price: lastEv.level,
            time: lastEv.toTime,
            isTrap: lastEv.isTrap,
        } : null,
        poiRows: rows.slice(0, 7),
    };

    return {
        breakers,
        inverseFvgs,
        oteZone,
        mtfPoi,
        obConfluence,
        eqConfluence,
        telemetry,
        showBreakers,
        showOte,
        showMtfPoi,
        fvgExtendUnmitigated: true,
    };
}

export function detectSmcProAlert(
    base: SMCResult,
    pro: SmcProOverlayData,
    prevPrice: number,
    currPrice: number,
    lastStructSigRef: { current: string },
    cooldownMap: Map<string, number>,
    nowMs: number,
    cooldownMs: number = 60000
): SmcAlertEvent | null {
    // 1. New Swing/Internal CHoCH, BOS, or CVD Trap alert
    const ev = pro.telemetry.lastEvent;
    if (ev) {
        const sig = `${ev.time}:${ev.label}:${ev.bias}`;
        if (!lastStructSigRef.current) {
            lastStructSigRef.current = sig;
        } else if (lastStructSigRef.current !== sig) {
            lastStructSigRef.current = sig;
            const kind = ev.isTrap ? 'trap' : ev.label.includes('CHoCH') ? 'choch' : 'bos';
            return {
                id: `struct:${sig}`,
                kind,
                direction: ev.bias === 'bullish' ? 'up' : 'down',
                title: ev.isTrap
                    ? `⚠️ ${ev.label} CVD TRAP (${ev.bias.toUpperCase()})`
                    : `${ev.label} (${ev.bias.toUpperCase()})`,
                price: ev.price,
            };
        }
    }

    // 2. Price entering unmitigated OB / Breaker / HTF POI / FVG midpoint
    if (prevPrice > 0 && currPrice > 0 && prevPrice !== currPrice) {
        for (let i = 0; i < pro.telemetry.poiRows.length; i++) {
            const row = pro.telemetry.poiRows[i];
            if (row.kind !== 'OB' && row.kind !== 'BB' && row.kind !== 'HTF' && row.kind !== 'IFVG') continue;
            if (row.bandLow === undefined || row.bandHigh === undefined) continue;

            const wasOutside = prevPrice < row.bandLow || prevPrice > row.bandHigh;
            const nowInside = currPrice >= row.bandLow && currPrice <= row.bandHigh;
            if (!wasOutside || !nowInside) continue;

            const key = `poi:${row.id}`;
            const lastAt = cooldownMap.get(key) || 0;
            if (nowMs - lastAt < cooldownMs) continue;

            cooldownMap.set(key, nowMs);
            return {
                id: key,
                kind: 'poi_tap',
                direction: row.side === 'bullish' ? 'up' : 'down',
                title: `Entered ${row.label}${row.confluence ? ` (${row.confluence.badgeText})` : ''}`,
                price: row.price,
            };
        }
    }

    return null;
}

export const playSmcProAlertSound = (direction: 'up' | 'down', isChochOrTrap: boolean = false): void => {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const freqs = isChochOrTrap
            ? (direction === 'up' ? [523.25, 659.25, 987.77] : [659.25, 493.88, 349.23])
            : (direction === 'up' ? [587.33, 783.99] : [493.88, 369.99]);

        freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, now + idx * 0.08);
            gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
            gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.08 + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.16);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + idx * 0.08);
            osc.stop(now + idx * 0.08 + 0.18);
        });
        setTimeout(() => {
            try { ctx.close(); } catch {}
        }, 500);
    } catch {
        // Ignore browser audio autoplay restrictions
    }
};
