import type { BboTickEvent, MarkPriceEvent, TradeTickEvent } from './liveMarketHub';

export interface ParsedDirectStreamPayload {
    trades?: TradeTickEvent[];
    bbo?: BboTickEvent;
    mark?: MarkPriceEvent;
}

export interface DirectExchangeStreamSpec {
    url: string;
    subscribePayloads?: string[];
    pingIntervalMs?: number;
    pingPayload?: string;
    parseMessage: (rawText: string) => ParsedDirectStreamPayload | null;
}

function normalizeTsMs(rawTs?: number): number {
    if (!rawTs || !Number.isFinite(rawTs) || rawTs <= 0) return Date.now();
    return rawTs < 10000000000 ? rawTs * 1000 : rawTs;
}

function parseBinancePayload(rawText: string): ParsedDirectStreamPayload | null {
    const msg = JSON.parse(rawText);
    const d = msg?.data || msg;
    if (!d) return null;

    if (d.e === 'aggTrade' || d.e === 'trade') {
        const price = Number(d.p || 0);
        const qty = Number(d.q || 0);
        if (price <= 0 || qty <= 0) return null;
        const ts = normalizeTsMs(Number(d.T || d.E || Date.now()));
        const isBuyerMaker = Boolean(d.m);
        return {
            trades: [
                {
                    id: d.a !== undefined ? String(d.a) : d.t !== undefined ? String(d.t) : undefined,
                    price,
                    volume: qty,
                    quantity: qty,
                    timestamp: ts,
                    side: isBuyerMaker ? 'sell' : 'buy',
                    isBuyerMaker,
                },
            ],
        };
    }

    if (d.e === 'markPriceUpdate') {
        const markPrice = Number(d.p || 0);
        if (markPrice <= 0) return null;
        const indexPrice = Number(d.i || 0);
        const fundingRate = d.r !== undefined ? Number(d.r) : undefined;
        const nextFundingTime = d.T !== undefined ? Number(d.T) : undefined;
        return {
            mark: {
                markPrice,
                indexPrice: indexPrice > 0 ? indexPrice : undefined,
                fundingRate: Number.isFinite(fundingRate) ? fundingRate : undefined,
                nextFundingTime: Number.isFinite(nextFundingTime) ? nextFundingTime : undefined,
                timestamp: normalizeTsMs(Number(d.E || Date.now())),
            },
        };
    }

    if (d.b !== undefined && d.a !== undefined) {
        const bestBid = Number(d.b || 0);
        const bestAsk = Number(d.a || 0);
        const bidQty = Number(d.B || 0);
        const askQty = Number(d.A || 0);
        if (bestBid > 0 && bestAsk > 0 && bestAsk >= bestBid) {
            return {
                bbo: {
                    bestBid,
                    bestAsk,
                    bidQty: bidQty > 0 ? bidQty : undefined,
                    askQty: askQty > 0 ? askQty : undefined,
                    timestamp: normalizeTsMs(Number(d.T || d.E || Date.now())),
                },
            };
        }
    }

    return null;
}

function buildBinanceSpecs(symbol: string): DirectExchangeStreamSpec[] {
    const clean = symbol.trim();
    if (!clean.includes('/')) return [];
    const isFutures = clean.includes(':');
    const [pairPart, settleRaw] = clean.split(':');
    const [baseRaw, quoteRaw] = pairPart.split('/');
    if (!baseRaw || !quoteRaw) return [];
    const base = baseRaw.toLowerCase();
    const quote = quoteRaw.toLowerCase();
    const settle = (settleRaw || '').toLowerCase();

    if (isFutures) {
        if (settle && settle === base) {
            const streamSym = `${base}${quote}_perp`;
            return [
                {
                    url: `wss://dstream.binance.com/stream?streams=${streamSym}@aggTrade/${streamSym}@bookTicker/${streamSym}@markPrice@1s`,
                    parseMessage: parseBinancePayload,
                },
            ];
        }
        // USDT-M Futures enforces route separation:
        //  - /public/stream delivers @bookTicker
        //  - /market/stream delivers @aggTrade and @markPrice@1s
        const streamSym = `${base}${quote}`;
        return [
            {
                url: `wss://fstream.binance.com/public/stream?streams=${streamSym}@bookTicker`,
                parseMessage: parseBinancePayload,
            },
            {
                url: `wss://fstream.binance.com/market/stream?streams=${streamSym}@aggTrade/${streamSym}@markPrice@1s`,
                parseMessage: parseBinancePayload,
            },
        ];
    }

    const streamSym = `${base}${quote}`;
    return [
        {
            url: `wss://stream.binance.com:9443/stream?streams=${streamSym}@aggTrade/${streamSym}@bookTicker`,
            parseMessage: parseBinancePayload,
        },
    ];
}

function buildBybitSpecs(symbol: string): DirectExchangeStreamSpec[] {
    const clean = symbol.trim().toUpperCase();
    if (!clean.includes('/')) return [];
    const isFutures = clean.includes(':');
    const [pairPart, settleRaw] = clean.split(':');
    const [base, quote] = pairPart.split('/');
    if (!base || !quote) return [];
    // Skip dated options or unusual contracts
    if (clean.includes('-')) return [];

    const bybitSym = `${base}${quote}`;
    const isInverse = isFutures && settleRaw === base;
    const url = isFutures
        ? isInverse
            ? 'wss://stream.bybit.com/v5/public/inverse'
            : 'wss://stream.bybit.com/v5/public/linear'
        : 'wss://stream.bybit.com/v5/public/spot';

    const subscribeMsg = JSON.stringify({
        op: 'subscribe',
        args: [`publicTrade.${bybitSym}`, `orderbook.1.${bybitSym}`],
    });

    // Per-socket BBO state so Bybit incremental `delta` frames (where unchanged side is [])
    // merge cleanly with the last known top bid/ask instead of dropping single-sided updates.
    let cachedBestBid = 0;
    let cachedBestAsk = 0;
    let cachedBidQty = 0;
    let cachedAskQty = 0;

    return [
        {
            url,
            subscribePayloads: [subscribeMsg],
            pingIntervalMs: 20000,
            pingPayload: JSON.stringify({ op: 'ping' }),
            parseMessage: (rawText: string): ParsedDirectStreamPayload | null => {
                const msg = JSON.parse(rawText);
                if (!msg || msg.op === 'pong' || msg.op === 'subscribe') return null;
                const topic = String(msg.topic || '');
                const data = msg.data;
                if (!data) return null;

                if (topic.startsWith('publicTrade.') && Array.isArray(data)) {
                    const trades: TradeTickEvent[] = [];
                    for (let i = 0; i < data.length; i++) {
                        const t = data[i];
                        const price = Number(t?.p || 0);
                        const qty = Number(t?.v || 0);
                        if (price <= 0 || qty <= 0) continue;
                        const sideRaw = String(t?.S || '').toLowerCase();
                        const side: 'buy' | 'sell' = sideRaw === 'sell' ? 'sell' : 'buy';
                        trades.push({
                            id: t?.i ? String(t.i) : undefined,
                            price,
                            volume: qty,
                            quantity: qty,
                            timestamp: normalizeTsMs(Number(t?.T || msg.ts || Date.now())),
                            side,
                            isBuyerMaker: side === 'sell',
                        });
                    }
                    return trades.length > 0 ? { trades } : null;
                }

                if (topic.startsWith('orderbook.1.') && typeof data === 'object') {
                    const isSnapshot = msg.type === 'snapshot';
                    if (isSnapshot) {
                        cachedBestBid = 0;
                        cachedBestAsk = 0;
                        cachedBidQty = 0;
                        cachedAskQty = 0;
                    }
                    const bArr = Array.isArray(data.b) ? data.b : [];
                    const aArr = Array.isArray(data.a) ? data.a : [];
                    for (let i = 0; i < bArr.length; i++) {
                        const px = Number(bArr[i]?.[0] || 0);
                        const qty = Number(bArr[i]?.[1] || 0);
                        if (px > 0 && qty > 0) {
                            cachedBestBid = px;
                            cachedBidQty = qty;
                            break;
                        }
                    }
                    for (let i = 0; i < aArr.length; i++) {
                        const px = Number(aArr[i]?.[0] || 0);
                        const qty = Number(aArr[i]?.[1] || 0);
                        if (px > 0 && qty > 0) {
                            cachedBestAsk = px;
                            cachedAskQty = qty;
                            break;
                        }
                    }
                    if (cachedBestBid > 0 && cachedBestAsk > 0 && cachedBestAsk >= cachedBestBid) {
                        return {
                            bbo: {
                                bestBid: cachedBestBid,
                                bestAsk: cachedBestAsk,
                                bidQty: cachedBidQty > 0 ? cachedBidQty : undefined,
                                askQty: cachedAskQty > 0 ? cachedAskQty : undefined,
                                timestamp: normalizeTsMs(Number(msg.ts || Date.now())),
                            },
                        };
                    }
                }
                return null;
            },
        },
    ];
}

function buildOkxSpecs(symbol: string): DirectExchangeStreamSpec[] {
    const clean = symbol.trim().toUpperCase();
    if (!clean.includes('/')) return [];
    const isFutures = clean.includes(':');
    const [pairPart] = clean.split(':');
    const [base, quote] = pairPart.split('/');
    if (!base || !quote) return [];

    const instId = isFutures ? `${base}-${quote}-SWAP` : `${base}-${quote}`;
    const subscribeMsg = JSON.stringify({
        op: 'subscribe',
        args: [
            { channel: 'trades', instId },
            { channel: 'bbo-tbt', instId },
        ],
    });

    return [
        {
            url: 'wss://ws.okx.com:8443/ws/v5/public',
            subscribePayloads: [subscribeMsg],
            pingIntervalMs: 25000,
            pingPayload: 'ping',
            parseMessage: (rawText: string): ParsedDirectStreamPayload | null => {
                if (rawText === 'pong') return null;
                const msg = JSON.parse(rawText);
                if (!msg || msg.event || !Array.isArray(msg.data) || msg.data.length === 0) return null;
                const ch = String(msg.arg?.channel || '');

                if (ch === 'trades') {
                    const trades: TradeTickEvent[] = [];
                    for (let i = 0; i < msg.data.length; i++) {
                        const t = msg.data[i];
                        const price = Number(t?.px || 0);
                        const qty = Number(t?.sz || 0);
                        if (price <= 0 || qty <= 0) continue;
                        const side: 'buy' | 'sell' = String(t?.side || '').toLowerCase() === 'sell' ? 'sell' : 'buy';
                        trades.push({
                            id: t?.tradeId ? String(t.tradeId) : undefined,
                            price,
                            volume: qty,
                            quantity: qty,
                            timestamp: normalizeTsMs(Number(t?.ts || Date.now())),
                            side,
                            isBuyerMaker: side === 'sell',
                        });
                    }
                    return trades.length > 0 ? { trades } : null;
                }

                if (ch === 'bbo-tbt') {
                    const top = msg.data[0];
                    const bArr = Array.isArray(top?.bids) ? top.bids : [];
                    const aArr = Array.isArray(top?.asks) ? top.asks : [];
                    const bestBid = bArr.length > 0 ? Number(bArr[0][0] || 0) : 0;
                    const bestAsk = aArr.length > 0 ? Number(aArr[0][0] || 0) : 0;
                    const bidQty = bArr.length > 0 ? Number(bArr[0][1] || 0) : 0;
                    const askQty = aArr.length > 0 ? Number(aArr[0][1] || 0) : 0;
                    if (bestBid > 0 && bestAsk > 0 && bestAsk >= bestBid) {
                        return {
                            bbo: {
                                bestBid,
                                bestAsk,
                                bidQty: bidQty > 0 ? bidQty : undefined,
                                askQty: askQty > 0 ? askQty : undefined,
                                timestamp: normalizeTsMs(Number(top?.ts || Date.now())),
                            },
                        };
                    }
                }
                return null;
            },
        },
    ];
}

/**
 * Returns direct browser public WebSocket stream specs for supported exchanges (Binance, Bybit, OKX).
 * Other exchanges cleanly return `[]` and rely seamlessly on the backend CCXT Pro relay.
 */
export function buildDirectExchangeStreamSpecs(exchange: string, symbol: string): DirectExchangeStreamSpec[] {
    const ex = String(exchange || '').trim().toLowerCase();
    if (ex === 'binance') return buildBinanceSpecs(symbol);
    if (ex === 'bybit') return buildBybitSpecs(symbol);
    if (ex === 'okx') return buildOkxSpecs(symbol);
    return [];
}
