export type AutoFiboAnchorMode = 'pivot' | 'rolling';
export type AutoFiboPreset = 'all' | 'core' | 'ote';
export type AutoFiboLabelAlign = 'left' | 'right';

export interface AutoFiboCandle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

export interface AutoFiboWallInput {
    price: number;
    type: 'buy' | 'sell';
    size?: number;
}

export interface AutoFiboMagnetInput {
    price: number;
    intensity?: number;
    weight?: number;
}

export interface FiboConfluenceInfo {
    wallUsd: number;
    wallSide: 'buy' | 'sell';
    magnetScore: number;
    badgeText: string;
}

export interface FibonacciLevel {
    level: number;
    price: number;
    title: string;
    shortTitle: string;
    color: string;
    cloudColor: string;
    isExtension: boolean;
    isKeyLevel: boolean;
    confluence?: FiboConfluenceInfo;
}

export interface FibonacciZoneBand {
    id: 'golden_pocket' | 'ote';
    label: string;
    topPrice: number;
    bottomPrice: number;
    fillColor: string;
    borderColor: string;
    textColor: string;
}

export interface FibonacciData {
    highest: number;
    lowest: number;
    highTime: number;
    lowTime: number;
    isBullish: boolean;
    anchorMode: AutoFiboAnchorMode;
    timeframeLabel: string;
    levels: FibonacciLevel[];
    zones: FibonacciZoneBand[];
    showCloud: boolean;
    cloudOpacity: number;
    labelAlign: AutoFiboLabelAlign;
    showPctDistance: boolean;
    compactLabels: boolean;
    currentPrice: number;
}

export interface AutoFiboCalcOptions {
    lookback: number;
    anchorMode: AutoFiboAnchorMode;
    pivotDepth: number;
    preset: AutoFiboPreset;
    showRetracements: boolean;
    showExtensions: boolean;
    showCloud: boolean;
    cloudOpacity: number;
    showGoldenPocket: boolean;
    showOteZone: boolean;
    labelAlign: AutoFiboLabelAlign;
    showPctDistance: boolean;
    compactLabels: boolean;
    showConfluence: boolean;
    timeframeLabel: string;
    isDark: boolean;
    currentPrice?: number;
    walls?: AutoFiboWallInput[];
    magnetZones?: AutoFiboMagnetInput[];
}

export interface FiboAlertEvent {
    level: number;
    title: string;
    price: number;
    direction: 'up' | 'down';
    isExtension: boolean;
}

interface RawFiboLevelDef {
    level: number;
    title: (isBullish: boolean) => string;
    shortTitle: string;
    color: (isDark: boolean) => string;
    cloudColorRgb: string | null;
    presets: AutoFiboPreset[];
    isKeyLevel?: boolean;
}

const FIBO_LEVEL_DEFS: RawFiboLevelDef[] = [
    {
        level: 0,
        title: (b) => (b ? '0% (High)' : '0% (Low)'),
        shortTitle: '0%',
        color: (d) => (d ? '#e2e8f0' : '#0f172a'),
        cloudColorRgb: '239, 68, 68',
        presets: ['all', 'core', 'ote'],
    },
    {
        level: 0.236,
        title: () => '23.6%',
        shortTitle: '23.6%',
        color: () => '#ef4444',
        cloudColorRgb: '132, 204, 22',
        presets: ['all'],
    },
    {
        level: 0.382,
        title: () => '38.2%',
        shortTitle: '38.2%',
        color: () => '#84cc16',
        cloudColorRgb: '34, 197, 94',
        presets: ['all', 'core'],
    },
    {
        level: 0.5,
        title: () => '50.0% (EQ)',
        shortTitle: '50%',
        color: () => '#22c55e',
        cloudColorRgb: '20, 184, 166',
        presets: ['all', 'core', 'ote'],
        isKeyLevel: true,
    },
    {
        level: 0.618,
        title: () => '61.8% (Golden)',
        shortTitle: '61.8%',
        color: () => '#14b8a6',
        cloudColorRgb: '59, 130, 246',
        presets: ['all', 'core', 'ote'],
        isKeyLevel: true,
    },
    {
        level: 0.65,
        title: () => '65.0% (GP)',
        shortTitle: '65%',
        color: () => '#f59e0b',
        cloudColorRgb: '59, 130, 246',
        presets: [],
    },
    {
        level: 0.705,
        title: () => '70.5% (OTE)',
        shortTitle: '70.5%',
        color: () => '#38bdf8',
        cloudColorRgb: '59, 130, 246',
        presets: ['ote'],
        isKeyLevel: true,
    },
    {
        level: 0.786,
        title: () => '78.6%',
        shortTitle: '78.6%',
        color: () => '#3b82f6',
        cloudColorRgb: '156, 163, 175',
        presets: ['all', 'core', 'ote'],
    },
    {
        level: 1,
        title: (b) => (b ? '100% (Low)' : '100% (High)'),
        shortTitle: '100%',
        color: (d) => (d ? '#e2e8f0' : '#0f172a'),
        cloudColorRgb: null,
        presets: ['all', 'core', 'ote'],
    },
    {
        level: 1.272,
        title: () => '1.272 (Cons)',
        shortTitle: '1.272',
        color: () => '#d946ef',
        cloudColorRgb: null,
        presets: ['all', 'core'],
    },
    {
        level: 1.618,
        title: () => '1.618 (Golden)',
        shortTitle: '1.618',
        color: () => '#a855f7',
        cloudColorRgb: null,
        presets: ['all', 'core', 'ote'],
        isKeyLevel: true,
    },
    {
        level: 2.0,
        title: () => '2.0 (Double)',
        shortTitle: '2.0',
        color: () => '#ec4899',
        cloudColorRgb: null,
        presets: ['all'],
    },
    {
        level: 2.618,
        title: () => '2.618 (Aggr)',
        shortTitle: '2.618',
        color: () => '#f43f5e',
        cloudColorRgb: null,
        presets: ['all', 'core'],
    },
    {
        level: 3.618,
        title: () => '3.618 (Extr)',
        shortTitle: '3.618',
        color: () => '#fb923c',
        cloudColorRgb: null,
        presets: ['all'],
    },
    {
        level: 4.236,
        title: () => '4.236 (Max)',
        shortTitle: '4.236',
        color: () => '#f59e0b',
        cloudColorRgb: null,
        presets: ['all'],
    },
];

export const formatCompactUsd = (usd: number): string => {
    if (!Number.isFinite(usd) || usd <= 0) return '$0';
    if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`;
    if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(1)}M`;
    if (usd >= 1_000) return `$${(usd / 1_000).toFixed(0)}K`;
    return `$${usd.toFixed(0)}`;
};

function findRollingSwing(windowData: AutoFiboCandle[]) {
    let highest = -Infinity;
    let lowest = Infinity;
    let highTime = 0;
    let lowTime = 0;
    let highIdx = 0;
    let lowIdx = 0;

    for (let i = 0; i < windowData.length; i++) {
        const bar = windowData[i];
        if (!bar || !Number.isFinite(bar.high) || !Number.isFinite(bar.low)) continue;
        if (bar.high > highest) {
            highest = bar.high;
            highTime = Number(bar.time);
            highIdx = i;
        }
        if (bar.low < lowest) {
            lowest = bar.low;
            lowTime = Number(bar.time);
            lowIdx = i;
        }
    }

    return { highest, lowest, highTime, lowTime, highIdx, lowIdx };
}

function findPivotSwing(windowData: AutoFiboCandle[], rawDepth: number) {
    const depth = Math.min(20, Math.max(2, Math.floor(rawDepth)));
    if (windowData.length < depth * 2 + 3) {
        return findRollingSwing(windowData);
    }

    const pivotHighs: { idx: number; price: number; time: number }[] = [];
    const pivotLows: { idx: number; price: number; time: number }[] = [];

    for (let i = depth; i < windowData.length - depth; i++) {
        const cur = windowData[i];
        if (!cur || !Number.isFinite(cur.high) || !Number.isFinite(cur.low)) continue;

        let isHigh = true;
        let isLow = true;
        for (let j = i - depth; j <= i + depth; j++) {
            if (j === i) continue;
            const neighbor = windowData[j];
            if (!neighbor) continue;
            if (neighbor.high > cur.high || (j > i && neighbor.high >= cur.high)) {
                isHigh = false;
            }
            if (neighbor.low < cur.low || (j > i && neighbor.low <= cur.low)) {
                isLow = false;
            }
            if (!isHigh && !isLow) break;
        }

        if (isHigh) pivotHighs.push({ idx: i, price: cur.high, time: Number(cur.time) });
        if (isLow) pivotLows.push({ idx: i, price: cur.low, time: Number(cur.time) });
    }

    if (pivotHighs.length === 0 || pivotLows.length === 0) {
        return findRollingSwing(windowData);
    }

    // Use the most recent confirmed structural leg (last Pivot High <-> last Pivot Low)
    let chosenHigh = pivotHighs[pivotHighs.length - 1];
    let chosenLow = pivotLows[pivotLows.length - 1];

    // If latest confirmed leg is inverted (e.g. sudden chop), pick the strongest valid leg
    if (chosenHigh.price <= chosenLow.price) {
        chosenHigh = pivotHighs.reduce((a, b) => (b.price > a.price ? b : a), pivotHighs[0]);
        chosenLow = pivotLows.reduce((a, b) => (b.price < a.price ? b : a), pivotLows[0]);
    }

    if (chosenHigh.price <= chosenLow.price) {
        return findRollingSwing(windowData);
    }

    return {
        highest: chosenHigh.price,
        lowest: chosenLow.price,
        highTime: chosenHigh.time,
        lowTime: chosenLow.time,
        highIdx: chosenHigh.idx,
        lowIdx: chosenLow.idx,
    };
}

function findLevelConfluence(
    price: number,
    tolerance: number,
    walls: AutoFiboWallInput[],
    magnetZones: AutoFiboMagnetInput[]
): FiboConfluenceInfo | undefined {
    let bestWallUsd = 0;
    let bestWallSide: 'buy' | 'sell' = 'buy';

    for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (!w || !Number.isFinite(w.price) || w.price <= 0) continue;
        if (Math.abs(w.price - price) <= tolerance) {
            const usd = (w.size || 0) * w.price;
            if (usd > bestWallUsd) {
                bestWallUsd = usd;
                bestWallSide = w.type;
            }
        }
    }

    let bestMagnetScore = 0;
    for (let i = 0; i < magnetZones.length; i++) {
        const m = magnetZones[i];
        if (!m || !Number.isFinite(m.price) || m.price <= 0) continue;
        if (Math.abs(m.price - price) <= tolerance) {
            const score = m.intensity ?? m.weight ?? 0;
            if (score > bestMagnetScore) {
                bestMagnetScore = score;
            }
        }
    }

    if (bestWallUsd <= 0 && bestMagnetScore <= 0) return undefined;

    const parts: string[] = [];
    if (bestWallUsd > 0) {
        parts.push(`${bestWallSide === 'buy' ? 'BID' : 'ASK'} ${formatCompactUsd(bestWallUsd)}`);
    }
    if (bestMagnetScore > 0) {
        parts.push('LIQ');
    }

    return {
        wallUsd: bestWallUsd,
        wallSide: bestWallSide,
        magnetScore: bestMagnetScore,
        badgeText: parts.join(' · '),
    };
}

export function calculateAutoFibo(
    candles: AutoFiboCandle[],
    options: AutoFiboCalcOptions
): FibonacciData | null {
    if (!candles || candles.length < 2) return null;

    const safeLookback = Math.min(1000, Math.max(10, Math.floor(Number(options.lookback) || 50)));
    const windowData = candles.slice(-Math.min(safeLookback, candles.length));
    if (windowData.length < 2) return null;

    const swing =
        options.anchorMode === 'pivot'
            ? findPivotSwing(windowData, options.pivotDepth)
            : findRollingSwing(windowData);

    const { highest, lowest, highTime, lowTime, highIdx, lowIdx } = swing;
    if (!Number.isFinite(highest) || !Number.isFinite(lowest) || highest <= lowest) {
        return null;
    }

    const isBullish =
        lowIdx !== highIdx
            ? lowIdx < highIdx
            : Number(windowData[highIdx]?.close ?? 0) >= Number(windowData[highIdx]?.open ?? 0);

    const diff = highest - lowest;
    const opacity = Math.min(0.45, Math.max(0.03, Number(options.cloudOpacity) || 0.15));
    const currentPrice = Number.isFinite(options.currentPrice) && (options.currentPrice || 0) > 0
        ? Number(options.currentPrice)
        : Number(windowData[windowData.length - 1]?.close ?? 0);

    const priceForLevel = (lvl: number): number =>
        isBullish
            ? (lvl <= 1 ? highest - diff * lvl : lowest + diff * lvl)
            : (lvl <= 1 ? lowest + diff * lvl : highest - diff * lvl);

    const walls = options.showConfluence && options.walls ? options.walls : [];
    const magnetZones = options.showConfluence && options.magnetZones ? options.magnetZones : [];

    const levels: FibonacciLevel[] = [];

    for (let i = 0; i < FIBO_LEVEL_DEFS.length; i++) {
        const def = FIBO_LEVEL_DEFS[i];
        const isExtension = def.level > 1;
        if (isExtension && !options.showExtensions) continue;
        if (!isExtension && !options.showRetracements) continue;

        const isInPreset = def.presets.includes(options.preset);
        const isGpExtra = def.level === 0.65 && options.showGoldenPocket;
        const isOteExtra = def.level === 0.705 && options.showOteZone;
        if (!isInPreset && !isGpExtra && !isOteExtra) continue;

        const price = priceForLevel(def.level);
        if (!Number.isFinite(price) || price <= 0) continue;

        const tolerance = Math.min(price * 0.0025, diff * 0.08);
        const confluence = (walls.length > 0 || magnetZones.length > 0)
            ? findLevelConfluence(price, tolerance, walls, magnetZones)
            : undefined;

        levels.push({
            level: def.level,
            price,
            title: def.title(isBullish),
            shortTitle: def.shortTitle,
            color: def.color(options.isDark),
            cloudColor: def.cloudColorRgb ? `rgba(${def.cloudColorRgb}, ${opacity})` : 'rgba(0,0,0,0)',
            isExtension,
            isKeyLevel: Boolean(def.isKeyLevel),
            confluence,
        });
    }

    const zones: FibonacciZoneBand[] = [];
    if (options.showRetracements && options.showGoldenPocket) {
        const p618 = priceForLevel(0.618);
        const p650 = priceForLevel(0.65);
        if (p618 > 0 && p650 > 0) {
            zones.push({
                id: 'golden_pocket',
                label: 'GOLDEN POCKET',
                topPrice: Math.max(p618, p650),
                bottomPrice: Math.min(p618, p650),
                fillColor: 'rgba(245, 158, 11, 0.22)',
                borderColor: 'rgba(245, 158, 11, 0.75)',
                textColor: '#fbbf24',
            });
        }
    }

    if (options.showRetracements && options.showOteZone) {
        const p618 = priceForLevel(0.618);
        const p786 = priceForLevel(0.786);
        if (p618 > 0 && p786 > 0) {
            zones.push({
                id: 'ote',
                label: 'ICT OTE ZONE',
                topPrice: Math.max(p618, p786),
                bottomPrice: Math.min(p618, p786),
                fillColor: 'rgba(56, 189, 248, 0.14)',
                borderColor: 'rgba(56, 189, 248, 0.55)',
                textColor: '#38bdf8',
            });
        }
    }

    return {
        highest,
        lowest,
        highTime,
        lowTime,
        isBullish,
        anchorMode: options.anchorMode,
        timeframeLabel: options.timeframeLabel,
        levels,
        zones,
        showCloud: options.showCloud,
        cloudOpacity: opacity,
        labelAlign: options.labelAlign,
        showPctDistance: options.showPctDistance,
        compactLabels: options.compactLabels,
        currentPrice,
    };
}

const ALERT_WATCH_LEVELS = new Set([0.5, 0.618, 0.65, 0.705, 0.786, 1, 1.618]);

export function detectFiboLevelCross(
    prevPrice: number,
    currPrice: number,
    levels: FibonacciLevel[],
    cooldownMap: Map<number, number>,
    nowMs: number,
    cooldownMs: number = 60000
): FiboAlertEvent | null {
    if (!Number.isFinite(prevPrice) || !Number.isFinite(currPrice) || prevPrice <= 0 || currPrice <= 0) {
        return null;
    }
    if (prevPrice === currPrice) return null;

    for (let i = 0; i < levels.length; i++) {
        const lvl = levels[i];
        if (!ALERT_WATCH_LEVELS.has(lvl.level)) continue;
        const crossedUp = prevPrice < lvl.price && currPrice >= lvl.price;
        const crossedDown = prevPrice > lvl.price && currPrice <= lvl.price;
        if (!crossedUp && !crossedDown) continue;

        const lastAlertAt = cooldownMap.get(lvl.level) || 0;
        if (nowMs - lastAlertAt < cooldownMs) continue;

        cooldownMap.set(lvl.level, nowMs);
        return {
            level: lvl.level,
            title: lvl.title,
            price: lvl.price,
            direction: crossedUp ? 'up' : 'down',
            isExtension: lvl.isExtension,
        };
    }
    return null;
}

export const playAutoFiboAlertSound = (direction: 'up' | 'down', isExtension: boolean): void => {
    if (typeof window === 'undefined') return;
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const freqs = isExtension
            ? [659.25, 987.77, 1318.51]
            : direction === 'up'
                ? [523.25, 783.99]
                : [523.25, 392.0];

        freqs.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.08);
            gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
            gain.gain.exponentialRampToValueAtTime(0.07, now + idx * 0.08 + 0.015);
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
        // Ignore audio context errors if autoplay blocked
    }
};
