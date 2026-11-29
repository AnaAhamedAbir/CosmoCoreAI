import apiClient from '@/services/client';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';
import type {
  LiveTicker,
  SentinelAlert,
  SentinelAlertCreatePayload,
  SentinelAlertEvent,
  SentinelAlertUpdatePayload,
  SentinelEngineHealth,
  SentinelMarket,
  SentinelOverview,
  SentinelWatchlist,
  SentinelWatchlistItem,
  SentinelWsMessage,
  SymbolCatalogItem,
} from '@/types/sentinel';

export const sentinelService = {
  async getOverview(eventsLimit = 50): Promise<SentinelOverview> {
    const { data } = await apiClient.get<SentinelOverview>('/sentinels/overview', {
      params: { events_limit: eventsLimit },
    });
    return data;
  },

  async getStatus(): Promise<SentinelEngineHealth> {
    const { data } = await apiClient.get<SentinelEngineHealth>('/sentinels/status');
    return data;
  },

  async searchSymbols(
    query: string,
    market: SentinelMarket = 'spot',
    limit = 30
  ): Promise<SymbolCatalogItem[]> {
    const { data } = await apiClient.get<SymbolCatalogItem[]>('/sentinels/symbols', {
      params: { q: query, market, limit },
    });
    return data;
  },

  async getTickers(
    market: SentinelMarket,
    symbols: string[]
  ): Promise<Record<string, LiveTicker>> {
    if (symbols.length === 0) return {};
    const { data } = await apiClient.get<Record<string, LiveTicker>>('/sentinels/tickers', {
      params: { market, symbols: symbols.join(',') },
    });
    return data;
  },

  async getSparklines(
    market: SentinelMarket,
    symbols: string[],
    interval: '5m' | '15m' | '1h' | '4h' | '1d' = '1h',
    limit = 24
  ): Promise<Record<string, number[]>> {
    if (symbols.length === 0) return {};
    const { data } = await apiClient.get<Record<string, number[]>>('/sentinels/sparklines', {
      params: { market, symbols: symbols.join(','), interval, limit },
    });
    return data;
  },

  // ── Watchlists ──────────────────────────────────────────────────────────────

  async createWatchlist(name: string): Promise<SentinelWatchlist> {
    const { data } = await apiClient.post<SentinelWatchlist>('/sentinels/watchlists', { name });
    return data;
  },

  async renameWatchlist(watchlistId: number, name: string): Promise<SentinelWatchlist> {
    const { data } = await apiClient.patch<SentinelWatchlist>(
      `/sentinels/watchlists/${watchlistId}`,
      { name }
    );
    return data;
  },

  async deleteWatchlist(watchlistId: number): Promise<void> {
    await apiClient.delete(`/sentinels/watchlists/${watchlistId}`);
  },

  async addWatchlistItem(
    watchlistId: number,
    symbol: string,
    market: SentinelMarket = 'spot'
  ): Promise<SentinelWatchlistItem> {
    const { data } = await apiClient.post<SentinelWatchlistItem>(
      `/sentinels/watchlists/${watchlistId}/items`,
      { symbol, market, exchange: 'binance' }
    );
    return data;
  },

  async removeWatchlistItem(watchlistId: number, itemId: number): Promise<void> {
    await apiClient.delete(`/sentinels/watchlists/${watchlistId}/items/${itemId}`);
  },

  // ── Alerts ──────────────────────────────────────────────────────────────────

  async createAlert(payload: SentinelAlertCreatePayload): Promise<SentinelAlert> {
    const { data } = await apiClient.post<SentinelAlert>('/sentinels/alerts', payload);
    return data;
  },

  async updateAlert(
    alertId: number,
    payload: SentinelAlertUpdatePayload
  ): Promise<SentinelAlert> {
    const { data } = await apiClient.patch<SentinelAlert>(`/sentinels/alerts/${alertId}`, payload);
    return data;
  },

  async deleteAlert(alertId: number): Promise<void> {
    await apiClient.delete(`/sentinels/alerts/${alertId}`);
  },

  // ── History ─────────────────────────────────────────────────────────────────

  async getEvents(limit = 50): Promise<SentinelAlertEvent[]> {
    const { data } = await apiClient.get<SentinelAlertEvent[]>('/sentinels/events', {
      params: { limit },
    });
    return data;
  },

  async clearEvents(): Promise<void> {
    await apiClient.delete('/sentinels/events');
  },

  // ── Authenticated Real-Time Stream ──────────────────────────────────────────

  connectStream(
    onMessage: (msg: SentinelWsMessage) => void,
    onStateChange?: (connected: boolean) => void
  ): () => void {
    let disposed = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let backoffMs = 1500;

    const connect = async () => {
      if (disposed) return;
      try {
        const wsUrl = await buildAuthenticatedWsUrl('/ws/sentinels');
        if (!wsUrl || disposed) {
          onStateChange?.(false);
          return;
        }

        const ws = new WebSocket(wsUrl);
        socket = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          backoffMs = 1500;
          onStateChange?.(true);
        };

        ws.onmessage = (evt) => {
          if (disposed) return;
          try {
            const parsed = JSON.parse(evt.data) as SentinelWsMessage;
            onMessage(parsed);
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          onStateChange?.(false);
          if (!disposed) {
            retryTimer = setTimeout(() => {
              backoffMs = Math.min(backoffMs * 1.8, 15000);
              void connect();
            }, backoffMs);
          }
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        };
      } catch {
        onStateChange?.(false);
        if (!disposed) {
          retryTimer = setTimeout(() => {
            backoffMs = Math.min(backoffMs * 1.8, 15000);
            void connect();
          }, backoffMs);
        }
      }
    };

    void connect();

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore
        }
      }
    };
  },
};

// ── Shared Formatting Helpers ─────────────────────────────────────────────────

export function formatLivePrice(price: number | null | undefined): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return '—';
  if (price >= 1000) {
    return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (price >= 1) {
    return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  }
  if (price >= 0.01) {
    return `$${price.toFixed(5)}`;
  }
  return `$${price.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}`;
}

export function formatCompactVolume(vol: number | null | undefined): string {
  if (vol === null || vol === undefined || !Number.isFinite(vol) || vol <= 0) return '—';
  if (vol >= 1e9) return `$${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `$${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `$${(vol / 1e3).toFixed(1)}K`;
  return `$${vol.toFixed(0)}`;
}

export function extractApiError(err: any, fallback: string): string {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  if (typeof err?.message === 'string' && err.message.trim()) return err.message;
  return fallback;
}
