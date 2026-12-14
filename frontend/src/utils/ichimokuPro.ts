import { calculateIchimoku, type IchimokuDataPoint } from './indicators';
import {
    calculateWilderATR,
    findEmaWallConfluence,
    type EmaCandle,
    type EmaConfluenceInfo,
    type EmaMagnetInput,
    type EmaWallInput,
} from './emaPro';

export type IchimokuPresetId = 'classic' | 'crypto' | 'double_crypto' | 'scalp' | 'custom';

export interface IchimokuPresetConfig {
    id: Exclude<IchimokuPresetId, 'custom'>;
    label: string;
    shortLabel: string;
    tenkanPeriod: number;
    kijunPeriod: number;
    senkouBPeriod: number;
    displacement: number;
    description: string;
}

export const ICHIMOKU_PRESETS: Record<Exclude<IchimokuPresetId, 'custom'>, IchimokuPresetConfig> = {
    classic: {
        id: 'classic',
        label: 'Classic (9/26/52)',
        shortLabel: 'Classic',
        tenkanPeriod: 9,
        kijunPeriod: 26,
        senkouBPeriod: 52,
        displacement: 26,
        description: 'Traditional Goichi Hosoda settings for Forex, Stocks & Swing',
    },
    crypto: {
        id: 'crypto',
        label: 'Crypto 24/7 (10/30/60)',
        shortLabel: 'Crypto',
        tenkanPeriod: 10,
        kijunPeriod: 30,
        senkouBPeriod: 60,
        displacement: 30,
        description: 'Tuned for 24/7 crypto markets to filter false breakouts',
    },
    double_crypto: {
        id: 'double_crypto',
        label: 'Swing 2x (20/60/120)',
        shortLabel: 'Swing 2x',
        tenkanPeriod: 20,
        kijunPeriod: 60,
        senkouBPeriod: 120,
        displacement: 30,
        description: 'Institutional macro trend filter with wide Kumo structure',
    },
    scalp: {
        id: 'scalp',
        label: 'Scalp (6/13/26)',
        shortLabel: 'Scalp',
        tenkanPeriod: 6,
        kijunPeriod: 13,
        senkouBPeriod: 26,
        displacement: 13,
        description: 'Fast L2 scalping cloud for 1m/5m WallHunter execution',
    },
};

export function detectIchimokuPreset(
    tenkan: number,
    kijun: number,
    senkouB: number,
    displacement: number
): IchimokuPresetId {
    const entries = Object.values(ICHIMOKU_PRESETS);
    for (let i = 0; i < entries.length; i++) {
        const p = entries[i];
        if (
            p.tenkanPeriod === tenkan &&
            p.kijunPeriod === kijun &&
            p.senkouBPeriod === senkouB &&
            p.displacement === displacement
        ) {
            return p.id;
        }
    }
    return 'custom';
}

export type IchimokuSignalKind =
    | 'tk_bull'
    | 'tk_bear'
    | 'kumo_bull'
    | 'kumo_bear'
    | 'twist_bull'
    | 'twist_bear';

export type IchimokuSignalGrade = 'STRONG' | 'NEUTRAL' | 'WEAK';

export interface IchimokuSignalEvent {
    barIndex: number;
    time: any;
    kind: IchimokuSignalKind;
    side: 'buy' | 'sell';
    grade: IchimokuSignalGrade;
    label: string;
    price: number;
    /** Future Kumo twists sit at barIndex + displacement */
    plotOffsetBars: number;
}

export interface IchimokuLineLevel {
    key: 'tenkan' | 'kijun' | 'spanA' | 'spanB';
    label: string;
    value: number;
    confluence?: EmaConfluenceInfo;
}

export interface IchimokuTelemetry {
    tenkanPeriod: number;
    kijunPeriod: number;
    senkouBPeriod: number;
    displacement: number;
    presetId: IchimokuPresetId;
    currentPrice: number;
    tenkan: number | null;
    kijun: number | null;
    /** Displaced Span A at the current live candle */
    cloudSpanA: number | null;
    /** Displaced Span B at the current live candle */
    cloudSpanB: number | null;
    /** Forward-projected Span A (displacement bars ahead) */
    futureSpanA: number | null;
    /** Forward-projected Span B (displacement bars ahead) */
    futureSpanB: number | null;
    cloudTop: number | null;
    cloudBottom: number | null;
    cloudThicknessPct: number;
    cloudBias: 'ABOVE_BULL' | 'IN_CLOUD' | 'BELOW_BEAR' | 'WARMING';
    tkState: 'BULL' | 'BEAR' | 'NEUTRAL';
    chikouBias: 'CONFIRMED_BULL' | 'CONFIRMED_BEAR' | 'NEUTRAL';
    futureKumo: 'BULL' | 'BEAR' | 'FLAT';
    confluenceScore: number;
    setupGrade: 'A+' | 'A' | 'B' | 'CHOP';
    levels: IchimokuLineLevel[];
    latestSignal: IchimokuSignalEvent | null;
    wallConfluenceSummary: string | null;
}

export interface IchimokuProResult {
    points: IchimokuDataPoint[];
    displacement: number;
    signals: IchimokuSignalEvent[];
    telemetry: IchimokuTelemetry | null;
    isDark: boolean;
}

export interface CalculateIchimokuProOptions {
    tenkanPeriod?: number;
    kijunPeriod?: number;
    senkouBPeriod?: number;
    displacement?: number;
    isDark?: boolean;
    showConfluence?: boolean;
    walls?: EmaWallInput[];
    magnetZones?: EmaMagnetInput[];
}

function getDisplacedCloudAt(points: IchimokuDataPoint[], barIndex: number, disp: number): { spanA: number; spanB: number } | null {
    const srcIdx = barIndex - disp;
    if (srcIdx < 0 || srcIdx >= points.length) return null;
    const pt = points[srcIdx];
    if (!pt || pt.senkouA === null || pt.senkouB === null) return null;
    return { spanA: pt.senkouA, spanB: pt.senkouB };
}

/**
 * Computes Ichimoku Cloud points plus institutional signal grading (TK Cross, Kumo Breakout,
 * Kumo Twist), Chikou confirmation, and L2 orderbook wall/magnet confluence.
 */
export function calculateIchimokuPro(
    candles: { time: any; open?: number; high: number; low: number; close: number }[],
    options: CalculateIchimokuProOptions = {}
): IchimokuProResult {
    const tp = Math.max(1, Math.floor(Number(options.tenkanPeriod) || 9));
    const kp = Math.max(1, Math.floor(Number(options.kijunPeriod) || 26));
    const sbp = Math.max(1, Math.floor(Number(options.senkouBPeriod) || 52));
    const disp = Math.max(1, Math.floor(Number(options.displacement) || 26));
    const isDark = options.isDark ?? true;

    const points = calculateIchimoku(candles, tp, kp, sbp, disp);
    if (points.length === 0) {
        return {
            points: [],
            displacement: disp,
            signals: [],
            telemetry: null,
            isDark,
        };
    }

    const signals: IchimokuSignalEvent[] = [];

    for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const candle = candles[i];
        const prevCandle = candles[i - 1];
        if (!prev || !curr || !candle || !prevCandle) continue;

        const close = Number(candle.close);
        const prevClose = Number(prevCandle.close);
        const cloud = getDisplacedCloudAt(points, i, disp);
        const prevCloud = getDisplacedCloudAt(points, i - 1, disp);

        // 1. TK Cross (Tenkan / Kijun crossover, graded by Cloud position)
        if (
            prev.tenkan !== null &&
            prev.kijun !== null &&
            curr.tenkan !== null &&
            curr.kijun !== null
        ) {
            const wasBelowOrEq = prev.tenkan <= prev.kijun;
            const nowAbove = curr.tenkan > curr.kijun;
            const wasAboveOrEq = prev.tenkan >= prev.kijun;
            const nowBelow = curr.tenkan < curr.kijun;

            if (wasBelowOrEq && nowAbove) {
                let grade: IchimokuSignalGrade = 'NEUTRAL';
                if (cloud) {
                    const top = Math.max(cloud.spanA, cloud.spanB);
                    const bot = Math.min(cloud.spanA, cloud.spanB);
                    if (close > top) grade = 'STRONG';
                    else if (close < bot) grade = 'WEAK';
                }
                signals.push({
                    barIndex: i,
                    time: curr.time,
                    kind: 'tk_bull',
                    side: 'buy',
                    grade,
                    label: grade === 'STRONG' ? 'TK▲+' : 'TK▲',
                    price: curr.tenkan,
                    plotOffsetBars: 0,
                });
            } else if (wasAboveOrEq && nowBelow) {
                let grade: IchimokuSignalGrade = 'NEUTRAL';
                if (cloud) {
                    const top = Math.max(cloud.spanA, cloud.spanB);
                    const bot = Math.min(cloud.spanA, cloud.spanB);
                    if (close < bot) grade = 'STRONG';
                    else if (close > top) grade = 'WEAK';
                }
                signals.push({
                    barIndex: i,
                    time: curr.time,
                    kind: 'tk_bear',
                    side: 'sell',
                    grade,
                    label: grade === 'STRONG' ? 'TK▼+' : 'TK▼',
                    price: curr.tenkan,
                    plotOffsetBars: 0,
                });
            }
        }

        // 2. Kumo Breakout (Close exits the current displaced Cloud)
        if (cloud && prevCloud && Number.isFinite(close) && Number.isFinite(prevClose)) {
            const prevTop = Math.max(prevCloud.spanA, prevCloud.spanB);
            const prevBot = Math.min(prevCloud.spanA, prevCloud.spanB);
            const currTop = Math.max(cloud.spanA, cloud.spanB);
            const currBot = Math.min(cloud.spanA, cloud.spanB);

            if (prevClose <= prevTop && close > currTop) {
                const tkAligned = curr.tenkan !== null && curr.kijun !== null && curr.tenkan > curr.kijun;
                signals.push({
                    barIndex: i,
                    time: curr.time,
                    kind: 'kumo_bull',
                    side: 'buy',
                    grade: tkAligned ? 'STRONG' : 'NEUTRAL',
                    label: 'KUMO▲',
                    price: close,
                    plotOffsetBars: 0,
                });
            } else if (prevClose >= prevBot && close < currBot) {
                const tkAligned = curr.tenkan !== null && curr.kijun !== null && curr.tenkan < curr.kijun;
                signals.push({
                    barIndex: i,
                    time: curr.time,
                    kind: 'kumo_bear',
                    side: 'sell',
                    grade: tkAligned ? 'STRONG' : 'NEUTRAL',
                    label: 'KUMO▼',
                    price: close,
                    plotOffsetBars: 0,
                });
            }
        }

        // 3. Kumo Twist (Future Senkou A crossing Senkou B)
        if (
            prev.senkouA !== null &&
            prev.senkouB !== null &&
            curr.senkouA !== null &&
            curr.senkouB !== null
        ) {
            if (prev.senkouA <= prev.senkouB && curr.senkouA > curr.senkouB) {
                signals.push({
                    barIndex: i,
                    time: curr.time,
                    kind: 'twist_bull',
                    side: 'buy',
                    grade: 'NEUTRAL',
                    label: 'TWIST▲',
                    price: curr.senkouA,
                    plotOffsetBars: disp,
                });
            } else if (prev.senkouA >= prev.senkouB && curr.senkouA < curr.senkouB) {
                signals.push({
                    barIndex: i,
                    time: curr.time,
                    kind: 'twist_bear',
                    side: 'sell',
                    grade: 'NEUTRAL',
                    label: 'TWIST▼',
                    price: curr.senkouA,
                    plotOffsetBars: disp,
                });
            }
        }
    }

    // Build Live Telemetry for HUD & L2 Confluence
    const lastIdx = points.length - 1;
    const lastPt = points[lastIdx];
    const lastCandle = candles[candles.length - 1];
    const currentPrice = Number(lastCandle?.close) || 0;
    const activeCloud = getDisplacedCloudAt(points, lastIdx, disp);

    let cloudBias: IchimokuTelemetry['cloudBias'] = 'WARMING';
    let cloudTop: number | null = null;
    let cloudBottom: number | null = null;
    let cloudThicknessPct = 0;

    if (activeCloud && currentPrice > 0) {
        cloudTop = Math.max(activeCloud.spanA, activeCloud.spanB);
        cloudBottom = Math.min(activeCloud.spanA, activeCloud.spanB);
        cloudThicknessPct = ((cloudTop - cloudBottom) / currentPrice) * 100;
        if (currentPrice > cloudTop) cloudBias = 'ABOVE_BULL';
        else if (currentPrice < cloudBottom) cloudBias = 'BELOW_BEAR';
        else cloudBias = 'IN_CLOUD';
    }

    let tkState: IchimokuTelemetry['tkState'] = 'NEUTRAL';
    if (lastPt.tenkan !== null && lastPt.kijun !== null) {
        if (lastPt.tenkan > lastPt.kijun) tkState = 'BULL';
        else if (lastPt.tenkan < lastPt.kijun) tkState = 'BEAR';
    }

    // Chikou confirmation: current close compared to candle[lastIdx - disp].close (and cloud at that past bar)
    let chikouBias: IchimokuTelemetry['chikouBias'] = 'NEUTRAL';
    const pastIdx = lastIdx - disp;
    if (pastIdx >= 0 && candles[pastIdx] && currentPrice > 0) {
        const pastClose = Number(candles[pastIdx].close);
        const pastCloud = getDisplacedCloudAt(points, pastIdx, disp);
        if (Number.isFinite(pastClose)) {
            if (currentPrice > pastClose && (!pastCloud || currentPrice > Math.max(pastCloud.spanA, pastCloud.spanB))) {
                chikouBias = 'CONFIRMED_BULL';
            } else if (currentPrice < pastClose && (!pastCloud || currentPrice < Math.min(pastCloud.spanA, pastCloud.spanB))) {
                chikouBias = 'CONFIRMED_BEAR';
            }
        }
    }

    let futureKumo: IchimokuTelemetry['futureKumo'] = 'FLAT';
    if (lastPt.senkouA !== null && lastPt.senkouB !== null) {
        if (lastPt.senkouA > lastPt.senkouB) futureKumo = 'BULL';
        else if (lastPt.senkouA < lastPt.senkouB) futureKumo = 'BEAR';
    }

    // Directional Confluence Score (0-100)
    let bullPts = 0;
    let bearPts = 0;
    if (cloudBias === 'ABOVE_BULL') bullPts += 35;
    else if (cloudBias === 'BELOW_BEAR') bearPts += 35;

    if (tkState === 'BULL') bullPts += 25;
    else if (tkState === 'BEAR') bearPts += 25;

    if (chikouBias === 'CONFIRMED_BULL') bullPts += 20;
    else if (chikouBias === 'CONFIRMED_BEAR') bearPts += 20;

    if (futureKumo === 'BULL') bullPts += 20;
    else if (futureKumo === 'BEAR') bearPts += 20;

    const confluenceScore = cloudBias === 'IN_CLOUD' ? Math.min(45, Math.max(bullPts, bearPts)) : Math.max(bullPts, bearPts);
    const setupGrade: IchimokuTelemetry['setupGrade'] =
        cloudBias === 'IN_CLOUD'
            ? 'CHOP'
            : confluenceScore >= 90
                ? 'A+'
                : confluenceScore >= 70
                    ? 'A'
                    : 'B';

    // L2 Orderbook / Liquidation Magnet Confluence on Key Ichimoku Levels
    const levels: IchimokuLineLevel[] = [];
    const walls = options.walls || [];
    const magnetZones = options.magnetZones || [];
    const atrSeries = calculateWilderATR(candles as EmaCandle[], 14);
    const latestAtr = atrSeries.length > 0 ? atrSeries[atrSeries.length - 1] : 0;
    const tolerance = latestAtr > 0 ? latestAtr * 0.35 : currentPrice * 0.0025;
    const checkConf = Boolean(options.showConfluence && (walls.length > 0 || magnetZones.length > 0) && tolerance > 0);

    const pushLevel = (key: IchimokuLineLevel['key'], label: string, val: number | null) => {
        if (val === null || !Number.isFinite(val)) return;
        const confluence = checkConf ? findEmaWallConfluence(val, tolerance, walls, magnetZones) : undefined;
        levels.push({ key, label, value: val, confluence });
    };

    pushLevel('tenkan', `Tenkan (${tp})`, lastPt.tenkan);
    pushLevel('kijun', `Kijun (${kp})`, lastPt.kijun);
    if (activeCloud) {
        pushLevel('spanA', 'Span A', activeCloud.spanA);
        pushLevel('spanB', 'Span B', activeCloud.spanB);
    }

    const confHits = levels.filter((l) => Boolean(l.confluence));
    const wallConfluenceSummary =
        confHits.length > 0 ? `${confHits[0].label} · ${confHits[0].confluence!.badgeText}` : null;

    const liveBarSignals = signals.filter((s) => s.plotOffsetBars === 0);
    const latestSignal = liveBarSignals.length > 0 ? liveBarSignals[liveBarSignals.length - 1] : null;

    return {
        points,
        displacement: disp,
        signals,
        telemetry: {
            tenkanPeriod: tp,
            kijunPeriod: kp,
            senkouBPeriod: sbp,
            displacement: disp,
            presetId: detectIchimokuPreset(tp, kp, sbp, disp),
            currentPrice,
            tenkan: lastPt.tenkan,
            kijun: lastPt.kijun,
            cloudSpanA: activeCloud ? activeCloud.spanA : null,
            cloudSpanB: activeCloud ? activeCloud.spanB : null,
            futureSpanA: lastPt.senkouA,
            futureSpanB: lastPt.senkouB,
            cloudTop,
            cloudBottom,
            cloudThicknessPct,
            cloudBias,
            tkState,
            chikouBias,
            futureKumo,
            confluenceScore,
            setupGrade,
            levels,
            latestSignal,
            wallConfluenceSummary,
        },
        isDark,
    };
}

export const playIchimokuAlertSound = (side: 'buy' | 'sell', isStrong: boolean = false): void => {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const freqs = isStrong
            ? (side === 'buy' ? [440, 554.37, 659.25] : [659.25, 523.25, 392.0])
            : (side === 'buy' ? [493.88, 659.25] : [523.25, 392.0]);

        freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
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
        }, 520);
    } catch {
        // Ignore browser autoplay / AudioContext blocks
    }
};
