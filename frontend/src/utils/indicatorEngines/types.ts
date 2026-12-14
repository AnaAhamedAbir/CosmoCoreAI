export interface IndicatorDataPoint {
    time: string | number;
    value: number;
}

export interface SupertrendDataPoint {
    time: string | number;
    value: number;
    trend: 1 | -1;
    isBuy: boolean;
    isSell: boolean;
    upLine: number | null;
    dnLine: number | null;
    ohlc4?: number;
    high?: number;
    low?: number;
}

export interface BollingerBandsDataPoint {
    time: string | number;
    upper: number;
    middle: number;
    lower: number;
}

export interface MsbObZone {
    type: 'Bu-OB' | 'Be-OB' | 'Bu-BB' | 'Be-BB' | 'Bu-MB' | 'Be-MB';
    top: number;
    bottom: number;
    startX: number;
    endX: number;
    startTime?: any;
    endTime?: any;
    isBroken: boolean;
    id: string;
}

export interface MsbObDataPoint {
    time: string | number;
    high: number;
    low: number;
    isHigh: boolean;
    isLow: boolean;
    msbType: 'Bullish' | 'Bearish' | null;
    msbPrice: number | null;
    msbAvgIdx: number | null;
    zigzagPrice: number | null;
}

export interface MsbObResult {
    points: MsbObDataPoint[];
    zones: MsbObZone[];
    zigzagPoints?: { time: any; price: number; type: 'high' | 'low'; idx: number }[];
}

// Simple Moving Average
