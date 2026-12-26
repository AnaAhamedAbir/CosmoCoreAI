import { useState, useEffect, useRef } from 'react';
import { useToast } from '@/context/ToastContext';
import { getExchangeList, getExchangeMarkets, syncMarketData } from '@/services/backtester';
import { useMarketStore } from '@/store/marketStore';

export const useMarketData = () => {
    const { showToast } = useToast();
    const [exchanges, setExchanges] = useState<string[]>([]);
    const [markets, setMarkets] = useState<string[]>([]);
    const {
        globalExchange: selectedExchange,
        setGlobalExchange: setSelectedExchange,
        globalSymbol: symbol,
        setGlobalSymbol: setSymbol,
    } = useMarketStore();
    const [isLoadingMarkets, setIsLoadingMarkets] = useState(false);

    // Sync States
    const [isSyncing, setIsSyncing] = useState(false);
    const [syncProgress, setSyncProgress] = useState(0);
    const [syncStatusText, setSyncStatusText] = useState('Initializing connection...');
    const syncWsRef = useRef<WebSocket | null>(null);
    const syncCompletedToastRef = useRef(false);

    // Keep latest store values in refs to preserve user's persisted selections on mount
    const selectedExchangeRef = useRef(selectedExchange);
    selectedExchangeRef.current = selectedExchange;
    const symbolRef = useRef(symbol);
    symbolRef.current = symbol;

    // Initial Data Fetching
    useEffect(() => {
        let cancelled = false;
        const initData = async () => {
            try {
                const exList = await getExchangeList();
                if (cancelled || !Array.isArray(exList)) return;
                setExchanges(exList);
                const currentEx = selectedExchangeRef.current;
                if (exList.length > 0 && (!currentEx || !exList.includes(currentEx))) {
                    setSelectedExchange(exList[0]);
                }
            } catch (e) {
                console.error(e);
            }
        };
        initData();
        return () => {
            cancelled = true;
        };
    }, [setSelectedExchange]);

    // Load Markets when Exchange Changes
    useEffect(() => {
        let cancelled = false;
        const loadMarkets = async () => {
            if (!selectedExchange) return;
            setIsLoadingMarkets(true);
            try {
                const pairs = await getExchangeMarkets(selectedExchange);
                if (cancelled || !Array.isArray(pairs)) return;
                setMarkets(pairs);
                const currentSym = symbolRef.current;
                if (!currentSym || !pairs.includes(currentSym)) {
                    const defaultPair = pairs.includes('BTC/USDT') ? 'BTC/USDT' : pairs[0];
                    setSymbol(defaultPair || '');
                }
            } catch (error) {
                if (!cancelled) {
                    showToast('Failed to load market pairs', 'error');
                }
            } finally {
                if (!cancelled) setIsLoadingMarkets(false);
            }
        };
        loadMarkets();
        return () => {
            cancelled = true;
        };
    }, [selectedExchange, setSymbol, showToast]);

    // WebSocket Connection for Sync Progress (strictly scoped to active sync lifecycle)
    useEffect(() => {
        if (!isSyncing) {
            if (syncWsRef.current) {
                try {
                    syncWsRef.current.close(1000, 'Sync finished');
                } catch { /* ignore */ }
                syncWsRef.current = null;
            }
            return;
        }

        let ws: WebSocket | null = null;
        let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
        let isDisposed = false;

        const connectWebSocket = () => {
            if (isDisposed) return;

            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const host = window.location.host;
            const safeSymbol = symbol ? symbol.replace('/', '') : 'BTCUSDT';
            const wsUrl = `${protocol}//${host}/ws/market-data/${encodeURIComponent(safeSymbol)}`;

            ws = new WebSocket(wsUrl);
            syncWsRef.current = ws;

            ws.onopen = () => {
                if (isDisposed) {
                    ws?.close(1000);
                    return;
                }
                setSyncStatusText('Connected. Fetching data...');
            };

            ws.onmessage = (event) => {
                if (isDisposed) return;
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === 'sync_progress') {
                        const pct = typeof data.percent === 'number' ? data.percent : 0;
                        setSyncProgress(pct);
                        setSyncStatusText(data.status || 'Syncing data...');

                        if (pct >= 100) {
                            isDisposed = true;
                            try {
                                ws?.close(1000, 'Sync complete');
                            } catch { /* ignore */ }
                            syncWsRef.current = null;
                            setIsSyncing(false);
                            if (!syncCompletedToastRef.current) {
                                syncCompletedToastRef.current = true;
                                showToast('Data Sync Completed Successfully!', 'success');
                            }
                        }
                    }
                } catch {
                    // Ignore unrelated market frames
                }
            };

            ws.onerror = () => {
                if (isDisposed) return;
                setSyncStatusText('Syncing in progress...');
            };

            ws.onclose = (event) => {
                if (syncWsRef.current === ws) {
                    syncWsRef.current = null;
                }
                if (!isDisposed && event.code !== 1000) {
                    reconnectTimeout = setTimeout(connectWebSocket, 3000);
                }
            };
        };

        connectWebSocket();

        return () => {
            isDisposed = true;
            if (reconnectTimeout) clearTimeout(reconnectTimeout);
            if (ws) {
                try {
                    ws.close(1000, 'Cleanup');
                } catch { /* ignore */ }
            }
            if (syncWsRef.current === ws) {
                syncWsRef.current = null;
            }
        };
    }, [isSyncing, symbol, showToast]);

    const handleSyncData = async (timeframe: string, startDate: string, endDate: string) => {
        if (!symbol) {
            showToast('Please select a market pair first.', 'error');
            return;
        }
        syncCompletedToastRef.current = false;
        setIsSyncing(true);
        setSyncProgress(0);
        setSyncStatusText('Initiating Sync Request...');

        try {
            const response = await syncMarketData(symbol, timeframe, startDate, endDate, selectedExchange);
            if (response?.status === 'error') {
                showToast(`Sync Failed: ${response.message || 'Unknown error'}`, 'error');
            } else {
                setSyncProgress(100);
                if (!syncCompletedToastRef.current) {
                    syncCompletedToastRef.current = true;
                    showToast(`Data Sync Completed for ${symbol}!`, 'success');
                }
            }
        } catch (error: any) {
            console.error(error);
            const detail = error?.response?.data?.detail || 'Failed to sync market data.';
            showToast(String(detail), 'error');
        } finally {
            setIsSyncing(false);
            if (syncWsRef.current) {
                try {
                    syncWsRef.current.close(1000, 'Sync finished');
                } catch { /* ignore */ }
                syncWsRef.current = null;
            }
        }
    };

    return {
        exchanges,
        selectedExchange,
        setSelectedExchange,
        markets,
        symbol,
        setSymbol,
        isLoadingMarkets,
        isSyncing,
        syncProgress,
        syncStatusText,
        handleSyncData,
    };
};
