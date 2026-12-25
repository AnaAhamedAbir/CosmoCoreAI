import { useEffect, useRef, useState } from 'react';
import api from '@/services/api';
import type { SpikeNewsContextData } from '@/utils/spikeHazardEngine';

const REFRESH_INTERVAL_MS = 120_000;

export function useSpikeNewsContext(
    symbol: string,
    enabled: boolean,
    isProUser: boolean
): {
    spikeNewsContext: SpikeNewsContextData | null;
    spikeNewsRef: React.MutableRefObject<SpikeNewsContextData | null>;
} {
    const [spikeNewsContext, setSpikeNewsContext] = useState<SpikeNewsContextData | null>(null);
    const spikeNewsRef = useRef<SpikeNewsContextData | null>(null);

    useEffect(() => {
        if (!enabled || !isProUser || !symbol) {
            spikeNewsRef.current = null;
            setSpikeNewsContext(null);
            return;
        }

        // Clear stale news from prior symbol immediately so markers never cross-contaminate pairs
        spikeNewsRef.current = null;
        setSpikeNewsContext(null);

        let cancelled = false;

        const fetchContext = async () => {
            if (document.hidden) return;
            try {
                const res = await api.get('/advanced-metrics/spike-news-context', {
                    params: { symbol },
                });
                if (cancelled) return;
                const payload = res?.data?.data;
                if (payload && typeof payload === 'object') {
                    const normalized: SpikeNewsContextData = {
                        symbol: String(payload.symbol || symbol),
                        macroEvents: Array.isArray(payload.macro_events) ? payload.macro_events : [],
                        newsItems: Array.isArray(payload.news_items) ? payload.news_items : [],
                        fetchedAt: Number(payload.fetched_at || Math.floor(Date.now() / 1000)),
                    };
                    spikeNewsRef.current = normalized;
                    setSpikeNewsContext(normalized);
                }
            } catch {
                // Silent fail so live chart never breaks on transient network issues
            }
        };

        fetchContext();
        const timer = window.setInterval(fetchContext, REFRESH_INTERVAL_MS);

        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [symbol, enabled, isProUser]);

    return { spikeNewsContext, spikeNewsRef };
}
