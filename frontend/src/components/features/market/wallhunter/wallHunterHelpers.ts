export const getDefaultProxySymbol = (nativeSym: string): string =>
    nativeSym ? `${nativeSym.split('/')[0]}/USDT` : 'BTC/USDT';

export const parseIntInput = (raw: string): number | '' => {
    if (raw === '') return '';
    const parsed = parseInt(raw, 10);
    return Number.isNaN(parsed) ? '' : parsed;
};

export const parseFloatInput = (raw: string): number | '' => {
    if (raw === '') return '';
    const parsed = parseFloat(raw);
    return Number.isNaN(parsed) ? '' : parsed;
};

export const toSafeNumber = (val: unknown, fallback: number): number => {
    if (val === '' || val === null || val === undefined) return fallback;
    const parsed = Number(val);
    return Number.isNaN(parsed) ? fallback : parsed;
};

export const toSafeInt = (val: unknown, fallback: number): number => {
    if (val === '' || val === null || val === undefined) return fallback;
    const parsed = parseInt(String(val), 10);
    return Number.isNaN(parsed) ? fallback : parsed;
};
