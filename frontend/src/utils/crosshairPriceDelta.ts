export type CrosshairDeltaDirection = 'up' | 'down' | 'flat';

export interface CrosshairDeltaMetrics {
    hoverPrice: number;
    referencePrice: number;
    deltaAbs: number;
    deltaPct: number;
    pips: number | null;
    direction: CrosshairDeltaDirection;
    isForex: boolean;
    formattedPct: string;
    formattedAbs: string;
}

export function isForexMarket(symbol: string, exchange: string): boolean {
    if ((exchange || '').trim().toLowerCase() === 'oanda') return true;
    const upper = (symbol || '').trim().toUpperCase().replace(/:.*/, '');
    if (upper.includes('USDT') || upper.includes('USDC') || upper.includes('BUSD') || upper.includes('BTC') || upper.includes('ETH')) {
        return false;
    }
    return /^(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY|XAU|XAG)\/(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY)$/.test(upper);
}

export function getForexPipSize(symbol: string): number {
    const upper = (symbol || '').trim().toUpperCase();
    if (upper.includes('XAU')) return 0.1;
    if (upper.includes('XAG')) return 0.01;
    if (upper.includes('JPY')) return 0.01;
    return 0.0001;
}

export function formatSignedDeltaPct(pct: number): string {
    if (!Number.isFinite(pct)) return '0.00%';
    const abs = Math.abs(pct);
    const sign = pct > 0.00005 ? '+' : pct < -0.00005 ? '-' : '';
    if (abs >= 100) return `${sign}${abs.toFixed(1)}%`;
    if (abs >= 10) return `${sign}${abs.toFixed(2)}%`;
    return `${sign}${abs.toFixed(2)}%`;
}

export function formatSignedPriceDiff(
    deltaAbs: number,
    referencePrice: number,
    symbol: string,
    exchange: string
): { formattedAbs: string; pips: number | null; isForex: boolean } {
    const isForex = isForexMarket(symbol, exchange);
    if (!Number.isFinite(deltaAbs)) {
        return { formattedAbs: '--', pips: null, isForex };
    }

    const sign = deltaAbs > 0 ? '+' : deltaAbs < 0 ? '-' : '';
    const absVal = Math.abs(deltaAbs);

    if (isForex) {
        const pipSize = getForexPipSize(symbol);
        const pips = deltaAbs / pipSize;
        const absPips = Math.abs(pips);
        const formattedPips = absPips >= 100 ? absPips.toFixed(0) : absPips.toFixed(1);
        return {
            formattedAbs: `${sign}${formattedPips}p`,
            pips,
            isForex: true,
        };
    }

    const refAbs = Math.abs(referencePrice);
    let numStr: string;
    if (refAbs >= 10000) {
        numStr = absVal >= 10
            ? absVal.toLocaleString('en-US', { maximumFractionDigits: 0 })
            : absVal.toFixed(1);
    } else if (refAbs >= 100) {
        numStr = absVal >= 100
            ? absVal.toLocaleString('en-US', { maximumFractionDigits: 1 })
            : absVal.toFixed(2);
    } else if (refAbs >= 1) {
        numStr = absVal.toFixed(3);
    } else if (refAbs >= 0.01) {
        numStr = absVal.toFixed(4);
    } else if (refAbs >= 0.0001) {
        numStr = absVal.toFixed(6);
    } else {
        numStr = absVal.toExponential(1);
    }

    return {
        formattedAbs: `${sign}$${numStr}`,
        pips: null,
        isForex: false,
    };
}

export function computeCrosshairDelta(
    hoverPrice: number,
    referencePrice: number,
    symbol: string,
    exchange: string
): CrosshairDeltaMetrics | null {
    if (
        !Number.isFinite(hoverPrice) ||
        !Number.isFinite(referencePrice) ||
        hoverPrice <= 0 ||
        referencePrice <= 0
    ) {
        return null;
    }

    const deltaAbs = hoverPrice - referencePrice;
    const deltaPct = (deltaAbs / referencePrice) * 100;
    if (!Number.isFinite(deltaPct)) return null;

    const direction: CrosshairDeltaDirection =
        deltaPct > 0.0005 ? 'up' : deltaPct < -0.0005 ? 'down' : 'flat';

    const { formattedAbs, pips, isForex } = formatSignedPriceDiff(
        deltaAbs,
        referencePrice,
        symbol,
        exchange
    );

    return {
        hoverPrice,
        referencePrice,
        deltaAbs,
        deltaPct,
        pips,
        direction,
        isForex,
        formattedPct: formatSignedDeltaPct(deltaPct),
        formattedAbs,
    };
}

export function clampCrosshairY(
    y: number,
    containerHeight: number,
    topPadding = 16,
    bottomReserved = 42
): number {
    if (!Number.isFinite(y)) return topPadding;
    const maxY = Math.max(topPadding, containerHeight - bottomReserved);
    return Math.min(maxY, Math.max(topPadding, y));
}
