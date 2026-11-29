export interface OrderBookLevel {
    price: number;
    size: number;
    total: number;
}

export interface PreBucketedHeatmapLevel {
    price: number;
    volume: number;
    notional?: number;
    type: 'bid' | 'ask';
}

export interface MarketDepthData {
    bids: OrderBookLevel[];
    asks: OrderBookLevel[];
    walls: { price: number; type: 'buy' | 'sell'; size: number }[];
    currentPrice: number;
    heatmapLevels?: PreBucketedHeatmapLevel[];
    heatmapBucketSize?: number;
}

// Ensure this file is treated as a module or dedicated worker file
// The worker will receive raw string payloads, parse them, calculate walls if needed,
// sort arrays if needed, and send back the clean MarketDepthData object.

self.onmessage = (event: MessageEvent) => {
    try {
        const { type, payload } = event.data;

        if (type === 'PROCESS_MESSAGE') {
            const parsed = JSON.parse(payload);

            if (parsed.type === 'bbo') {
                self.postMessage({
                    type: 'BBO_READY',
                    data: {
                        bestBid: Number(parsed.bid || 0),
                        bestAsk: Number(parsed.ask || 0),
                        ts: parsed.ts || Date.now(),
                    }
                });
                return;
            }

            if (parsed.type === 'trade') {
                self.postMessage({
                    type: 'TRADE_READY',
                    data: {
                        price: parsed.currentPrice,
                        high: parsed.highPrice || parsed.currentPrice,
                        low: parsed.lowPrice || parsed.currentPrice,
                        volume: parsed.recentVolume || 0,
                        timestamp: parsed.timestamp || Date.now(),
                        side: parsed.side === 'buy' || parsed.side === 'sell' ? parsed.side : null,
                        trades: Array.isArray(parsed.trades) ? parsed.trades : undefined,
                    }
                });
                return;
            }

            // In a real scenario, you might do heavy sorting or aggregation here.
            // For now, we assume backend sends bids/asks. We just parse and send back.
            // Example of offloaded work: calculating totals, sorting by price.

            // Assuming payload corresponds directly to MarketDepthData for this example
            // If backend sends raw arrays that need reduction, do it here to save main thread.

            const processedData: MarketDepthData = {
                bids: parsed.bids || [],
                asks: parsed.asks || [],
                walls: parsed.walls || [],
                currentPrice: parsed.currentPrice || 0,
                ...(Array.isArray(parsed.heatmapLevels) && parsed.heatmapLevels.length > 0
                    ? {
                          heatmapLevels: parsed.heatmapLevels,
                          heatmapBucketSize: Number(parsed.heatmapBucketSize || 0),
                      }
                    : {}),
            };

            // Calculate totals if they aren't provided by backend (simulating heavy work)
            let bidTotal = 0;
            processedData.bids.forEach(b => {
                bidTotal += b.size;
                b.total = bidTotal; // Overwrite or add total
            });

            let askTotal = 0;
            processedData.asks.forEach(a => {
                askTotal += a.size;
                a.total = askTotal;
            });

            self.postMessage({ type: 'DATA_READY', data: processedData });
        }
    } catch (error) {
        console.error("Worker error processing market depth payload:", error);
    }
};

export { };
