import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CandlestickSeries, ColorType, createChart, type IChartApi, type ISeriesApi, type Time } from 'lightweight-charts';
import api from '@/services/api';
import { getDashboardSummary, type BotSummary as DashboardBotSummary, type QuotaSummary } from '@/services/dashboard';
import { fetchExchangeBalance, type ExchangeBalanceResult } from '@/services/settings';
import { useMarketStore } from '@/store/marketStore';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';

import GridHeader from '@/components/features/grid/GridHeader';
import GridConfigPanel from '@/components/features/grid/GridConfigPanel';
import GridChartAndTerminal from '@/components/features/grid/GridChartAndTerminal';
import GridConfirmModal from '@/components/features/grid/GridConfirmModal';
import MobileGridBotShell from '@/components/features/grid/MobileGridBotShell';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import type {
    GridApiKey,
    GridBotRecord,
    GridLogEntry,
    GridOrder,
    GridWsStatus,
} from '@/components/features/grid/types';

type ConfirmActionType = 'panic' | 'reset-paper' | 'live-start' | null;

const GridBot: React.FC = () => {
    const navigate = useNavigate();
    const { theme } = useTheme();
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const { globalExchange, globalSymbol, globalInterval } = useMarketStore();

    // Bots & Selection State
    const [bots, setBots] = useState<GridBotRecord[]>([]);
    const [selectedBotId, setSelectedBotId] = useState<number | null>(null);
    const [isRunning, setIsRunning] = useState(false);
    const [isBusy, setIsBusy] = useState(false);
    const [confirmAction, setConfirmAction] = useState<ConfirmActionType>(null);

    // Local Strategy Config (Never mutates globalMarketStore)
    const [exchange, setExchange] = useState(globalExchange || 'binance');
    const [pair, setPair] = useState(globalSymbol || 'BTC/USDT');
    const [debouncedPair, setDebouncedPair] = useState(globalSymbol || 'BTC/USDT');
    const [timeframe, setTimeframe] = useState(globalInterval || '15m');

    const [lowerLimit, setLowerLimit] = useState<number>(0);
    const [upperLimit, setUpperLimit] = useState<number>(0);
    const [gridCount, setGridCount] = useState<number>(10);
    const [amountPerGrid, setAmountPerGrid] = useState<number>(100);
    const [isPaperTrading, setIsPaperTrading] = useState<boolean>(true);
    const [paperBalance, setPaperBalance] = useState<number>(10000);
    const [paperBalanceInit, setPaperBalanceInit] = useState<number>(10000);
    const [apiKeyId, setApiKeyId] = useState<number | undefined>(undefined);
    const [hasUserEditedBounds, setHasUserEditedBounds] = useState<boolean>(false);

    // Real Backend Metrics & Telemetry
    const [totalProfit, setTotalProfit] = useState<number>(0);
    const [roi, setRoi] = useState<number>(0);
    const [currentPrice, setCurrentPrice] = useState<number>(0);
    const [activeOrders, setActiveOrders] = useState<GridOrder[]>([]);
    const [logs, setLogs] = useState<GridLogEntry[]>([]);
    const [wsStatus, setWsStatus] = useState<GridWsStatus>('disconnected');
    const [quota, setQuota] = useState<QuotaSummary | null>(null);
    const [exchangeBalances, setExchangeBalances] = useState<ExchangeBalanceResult[]>([]);
    const [dashboardGridMap, setDashboardGridMap] = useState<Record<number, DashboardBotSummary>>({});

    // Dynamic Market Lists
    const [availableExchanges, setAvailableExchanges] = useState<string[]>([]);
    const [availablePairs, setAvailablePairs] = useState<string[]>([]);
    const [isLoadingPairs, setIsLoadingPairs] = useState<boolean>(false);
    const [pairsError, setPairsError] = useState<string | null>(null);
    const [userApiKeys, setUserApiKeys] = useState<GridApiKey[]>([]);

    // Chart State & Refs
    const [isLoadingChart, setIsLoadingChart] = useState<boolean>(false);
    const [chartError, setChartError] = useState<string | null>(null);
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const gridLinesRef = useRef<any[]>([]);
    const logSeqRef = useRef(0);

    const addLocalLog = useCallback(
        (message: string, type: GridLogEntry['type'] = 'info') => {
            logSeqRef.current += 1;
            setLogs((prev) =>
                [
                    {
                        id: Date.now() * 1000 + (logSeqRef.current % 1000),
                        timestamp: new Date().toLocaleTimeString(),
                        message,
                        type,
                    },
                    ...prev,
                ].slice(0, 100)
            );
        },
        []
    );

    const handleSelectBot = useCallback(
        async (
            id: number,
            summaryOverride?: Record<number, DashboardBotSummary>,
            preserveLogs = false
        ) => {
            setSelectedBotId(id);
            if (!preserveLogs) {
                setLogs([]);
            }
            setHasUserEditedBounds(true);
            try {
                const res = await api.get<GridBotRecord>(`/grid-bot/${id}`);
                const bot = res.data;
                const mapToUse = summaryOverride ?? dashboardGridMap;
                const dashBot = mapToUse[id];

                const nextPair = bot.pair;
                const nextExchange = (bot.exchange || 'binance').toLowerCase();
                const marketChanged = nextPair !== pair || nextExchange !== exchange.toLowerCase();

                setPair(nextPair);
                setDebouncedPair(nextPair);
                if (marketChanged) {
                    setCurrentPrice(0);
                    if (seriesRef.current) {
                        seriesRef.current.setData([]);
                    }
                }

                setExchange(nextExchange);
                setLowerLimit(bot.lower_limit);
                setUpperLimit(bot.upper_limit);
                setGridCount(bot.grid_count);
                setAmountPerGrid(bot.amount_per_grid);
                setIsPaperTrading(Boolean(bot.is_paper_trading));
                setApiKeyId(bot.api_key_id ?? undefined);
                setIsRunning(Boolean(bot.is_active));

                const initBal = bot.paper_balance_initial || 10000;
                const curBal = bot.paper_balance_current ?? initBal;
                setPaperBalance(curBal);
                setPaperBalanceInit(initBal);

                const profitVal = bot.total_profit ?? dashBot?.pnl ?? 0;
                setTotalProfit(profitVal);

                if (dashBot?.pnl_percent !== undefined) {
                    setRoi(dashBot.pnl_percent);
                } else if (bot.is_paper_trading && initBal > 0) {
                    setRoi(((curBal - initBal) / initBal) * 100);
                } else {
                    setRoi(0);
                }

                setActiveOrders(Array.isArray(bot.orders) ? bot.orders : []);
            } catch {
                showToast('Failed to load bot details.', 'error');
            }
        },
        [dashboardGridMap, exchange, pair, showToast]
    );

    const loadBotsAndTelemetry = useCallback(
        async (autoSelectFirst = false) => {
            const [botsRes, summaryRes] = await Promise.allSettled([
                api.get<GridBotRecord[]>('/grid-bot/'),
                getDashboardSummary('1M'),
            ]);

            const nextDashMap: Record<number, DashboardBotSummary> = {};
            if (summaryRes.status === 'fulfilled' && summaryRes.value) {
                setQuota(summaryRes.value.quota ?? null);
                summaryRes.value.bots
                    ?.filter((b) => b.engine === 'grid')
                    .forEach((b) => {
                        nextDashMap[b.id] = b;
                    });
                setDashboardGridMap(nextDashMap);
            }

            if (botsRes.status === 'fulfilled' && Array.isArray(botsRes.value.data)) {
                const enriched = botsRes.value.data.map((b) => ({
                    ...b,
                    total_profit: b.total_profit ?? nextDashMap[b.id]?.pnl ?? 0,
                    pnl_percent: b.pnl_percent ?? nextDashMap[b.id]?.pnl_percent ?? 0,
                }));
                setBots(enriched);
                if (autoSelectFirst && enriched.length > 0 && !selectedBotId) {
                    void handleSelectBot(enriched[0].id, nextDashMap);
                }
            } else {
                showToast('Failed to load Grid Bots.', 'error');
            }
        },
        [handleSelectBot, selectedBotId, showToast]
    );

    // 1. Hydrate Bots, Exchanges, API Keys, Balances & Quota on Mount
    useEffect(() => {
        void loadBotsAndTelemetry(true);

        api.get<string[]>('/market-data/exchanges')
            .then((res) => {
                if (Array.isArray(res.data)) {
                    setAvailableExchanges(res.data.map((e) => String(e).toLowerCase()).sort());
                }
            })
            .catch(() => console.error('Failed to load exchanges'));

        api.get<GridApiKey[]>('/users/api-keys')
            .then((res) => {
                if (Array.isArray(res.data)) {
                    setUserApiKeys(res.data);
                }
            })
            .catch(() => console.error('Failed to load API keys'));

        fetchExchangeBalance()
            .then((data) => {
                if (Array.isArray(data)) setExchangeBalances(data);
            })
            .catch(() => {
                // Silent if user has no keys
            });
    }, []);

    // 2. Load Pairs for Selected Exchange
    const loadPairsForExchange = useCallback(
        async (ex: string) => {
            if (!ex) return;
            setIsLoadingPairs(true);
            setPairsError(null);
            try {
                const res = await api.get<string[]>(`/market-data/markets/${encodeURIComponent(ex.toLowerCase())}`);
                if (Array.isArray(res.data)) {
                    const usdtPairs = res.data.filter((p) => p.endsWith('/USDT') || p.endsWith('/USD')).sort();
                    const otherPairs = res.data.filter((p) => !p.endsWith('/USDT') && !p.endsWith('/USD')).sort();
                    const sorted = [...usdtPairs, ...otherPairs];
                    setAvailablePairs(sorted);
                    if (sorted.length === 0) {
                        setPairsError(`No markets found for ${ex.toUpperCase()}.`);
                    } else if (!selectedBotId && !sorted.includes(pair)) {
                        setPair(sorted[0]);
                    }
                }
            } catch (err: any) {
                setAvailablePairs([]);
                setPairsError(err?.response?.data?.detail || `Failed to load pairs for ${ex.toUpperCase()}.`);
            } finally {
                setIsLoadingPairs(false);
            }
        },
        [pair, selectedBotId]
    );

    useEffect(() => {
        if (exchange && availableExchanges.includes(exchange.toLowerCase())) {
            void loadPairsForExchange(exchange);
        }
    }, [exchange, availableExchanges, loadPairsForExchange]);

    // Keep apiKeyId valid for selected exchange
    useEffect(() => {
        if (isPaperTrading || userApiKeys.length === 0) return;
        const matching = userApiKeys.filter(
            (k) => k.exchange.toLowerCase() === exchange.toLowerCase() && k.is_enabled !== false
        );
        if (matching.length === 0) {
            setApiKeyId(undefined);
        } else if (!apiKeyId || !matching.some((k) => k.id === apiKeyId)) {
            setApiKeyId(matching[0].id);
        }
    }, [exchange, isPaperTrading, userApiKeys, apiKeyId]);

    // Debounce pair updates for market chart fetching
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedPair(pair);
        }, 500);
        return () => window.clearTimeout(timer);
    }, [pair]);

    // 3. Initialize Lightweight-Charts with ResizeObserver
    useEffect(() => {
        const container = chartContainerRef.current;
        if (!container) return;

        const isDark = theme === 'dark';
        const chart = createChart(container, {
            layout: {
                background: { type: ColorType.Solid, color: 'transparent' },
                textColor: isDark ? '#CBD5E1' : '#334155',
            },
            grid: {
                vertLines: { color: isDark ? 'rgba(148,163,184,0.1)' : '#E2E8F0' },
                horzLines: { color: isDark ? 'rgba(148,163,184,0.1)' : '#E2E8F0' },
            },
            width: container.clientWidth || 320,
            height: isPhoneMobileUI ? (container.clientHeight || 285) : 440,
            timeScale: {
                timeVisible: true,
                secondsVisible: false,
                borderColor: isDark ? 'rgba(148,163,184,0.2)' : '#CBD5E1',
            },
            rightPriceScale: {
                borderColor: isDark ? 'rgba(148,163,184,0.2)' : '#CBD5E1',
            },
        });

        const series = chart.addSeries(CandlestickSeries, {
            upColor: '#10B981',
            downColor: '#F43F5E',
            borderVisible: false,
            wickUpColor: '#10B981',
            wickDownColor: '#F43F5E',
        });

        chartRef.current = chart;
        seriesRef.current = series;

        const observer = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const w = Math.floor(entry.contentRect.width);
                const h = Math.floor(entry.contentRect.height);
                if (w > 0) {
                    if (isPhoneMobileUI && h > 0) {
                        chart.applyOptions({ width: w, height: h });
                    } else {
                        chart.applyOptions({ width: w });
                    }
                }
            }
        });
        observer.observe(container);

        return () => {
            observer.disconnect();
            gridLinesRef.current = [];
            chart.remove();
            chartRef.current = null;
            seriesRef.current = null;
        };
    }, [isPhoneMobileUI]);

    // Dynamic chart theme sync
    useEffect(() => {
        if (!chartRef.current) return;
        const isDark = theme === 'dark';
        chartRef.current.applyOptions({
            layout: {
                background: { type: ColorType.Solid, color: 'transparent' },
                textColor: isDark ? '#CBD5E1' : '#334155',
            },
            grid: {
                vertLines: { color: isDark ? 'rgba(148,163,184,0.1)' : '#E2E8F0' },
                horzLines: { color: isDark ? 'rgba(148,163,184,0.1)' : '#E2E8F0' },
            },
            timeScale: { borderColor: isDark ? 'rgba(148,163,184,0.2)' : '#CBD5E1' },
            rightPriceScale: { borderColor: isDark ? 'rgba(148,163,184,0.2)' : '#CBD5E1' },
        });
    }, [theme]);

    // 4. Fetch Real Historical Candles + Live Candle WS
    useEffect(() => {
        if (
            !debouncedPair ||
            !seriesRef.current ||
            !availableExchanges.includes(exchange.toLowerCase()) ||
            !debouncedPair.includes('/')
        ) {
            return;
        }

        let ws: WebSocket | null = null;
        let aborted = false;

        const fetchHistoryAndConnectWs = async () => {
            setIsLoadingChart(true);
            setChartError(null);
            try {
                const res = await api.get('/market-data/klines', {
                    params: {
                        symbol: debouncedPair,
                        interval: timeframe,
                        limit: 500,
                        exchange: exchange.toLowerCase(),
                    },
                });
                if (aborted) return;

                const candles = (Array.isArray(res.data) ? res.data : []).map((k: any) => ({
                    time: (k[0] / 1000) as Time,
                    open: parseFloat(k[1]),
                    high: parseFloat(k[2]),
                    low: parseFloat(k[3]),
                    close: parseFloat(k[4]),
                }));

                if (seriesRef.current && !aborted) {
                    seriesRef.current.setData(candles);
                    chartRef.current?.timeScale().fitContent();
                    if (candles.length > 0) {
                        const lastPrice = candles[candles.length - 1].close;
                        setCurrentPrice(lastPrice);
                        // Auto-fit bounds around real market price for new unsaved strategies
                        if (!selectedBotId && !hasUserEditedBounds && lastPrice > 0) {
                            const decimals = lastPrice < 1 ? 6 : lastPrice < 100 ? 4 : 2;
                            setLowerLimit(Number((lastPrice * 0.95).toFixed(decimals)));
                            setUpperLimit(Number((lastPrice * 1.05).toFixed(decimals)));
                        }
                    }
                }
            } catch (err: any) {
                if (!aborted) {
                    setChartError(err?.response?.data?.detail || `Failed to load market candles for ${debouncedPair}.`);
                }
            } finally {
                if (!aborted) setIsLoadingChart(false);
            }

            if (aborted) return;
            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const wsUrl = `${protocol}//${window.location.host}/api/v1/market-data/ws/candle?symbol=${encodeURIComponent(
                debouncedPair
            )}&interval=${encodeURIComponent(timeframe)}&exchange=${encodeURIComponent(exchange.toLowerCase())}`;

            ws = new WebSocket(wsUrl);
            ws.onmessage = (event) => {
                if (aborted) return;
                try {
                    const data = JSON.parse(event.data);
                    const candle = {
                        time: (data.time / 1000) as Time,
                        open: data.open,
                        high: data.high,
                        low: data.low,
                        close: data.close,
                    };
                    seriesRef.current?.update(candle);
                    setCurrentPrice(data.close);
                } catch {
                    // Ignore malformed ticks
                }
            };
        };

        void fetchHistoryAndConnectWs();

        return () => {
            aborted = true;
            if (ws) ws.close();
        };
    }, [debouncedPair, exchange, availableExchanges, timeframe, selectedBotId, hasUserEditedBounds, isPhoneMobileUI]);

    // 5. Render Real Active Order Lines OR Preview Grid Lines on Chart
    useEffect(() => {
        if (!seriesRef.current || !chartRef.current) return;

        gridLinesRef.current.forEach((line) => seriesRef.current?.removePriceLine(line));
        gridLinesRef.current = [];

        if (isRunning && activeOrders.length > 0) {
            activeOrders.forEach((order) => {
                const color = order.side === 'buy' ? '#10B981' : '#F43F5E';
                const line = seriesRef.current?.createPriceLine({
                    price: order.price,
                    color,
                    lineWidth: 2,
                    lineStyle: 0,
                    axisLabelVisible: true,
                    title: `${order.side.toUpperCase()}`,
                });
                if (line) gridLinesRef.current.push(line);
            });
        } else if (upperLimit > lowerLimit && gridCount >= 2 && gridCount <= 100) {
            const step = (upperLimit - lowerLimit) / gridCount;
            for (let i = 0; i <= gridCount; i++) {
                const price = lowerLimit + i * step;
                const line = seriesRef.current?.createPriceLine({
                    price,
                    color: theme === 'dark' ? 'rgba(34, 211, 238, 0.45)' : 'rgba(8, 145, 178, 0.55)',
                    lineWidth: 1,
                    lineStyle: 2,
                    axisLabelVisible: i === 0 || i === gridCount,
                    title: i === 0 ? 'Lower' : i === gridCount ? 'Upper' : `G${i + 1}`,
                });
                if (line) gridLinesRef.current.push(line);
            }
        }
    }, [lowerLimit, upperLimit, gridCount, activeOrders, isRunning, theme, isPhoneMobileUI]);

    // 6. Authenticated WebSocket Logs for Selected Bot
    useEffect(() => {
        if (!selectedBotId) {
            setWsStatus('disconnected');
            return;
        }

        let cancelled = false;
        let ws: WebSocket | null = null;
        let reconnectTimer: number | null = null;

        const connectLogsWs = async () => {
            if (cancelled) return;
            setWsStatus('connecting');
            const url = await buildAuthenticatedWsUrl(`/api/v1/grid-bot/ws/logs/${selectedBotId}`);
            if (!url || cancelled) {
                setWsStatus('disconnected');
                return;
            }

            ws = new WebSocket(url);
            ws.onopen = () => {
                if (!cancelled) setWsStatus('connected');
            };
            ws.onmessage = (event) => {
                if (cancelled) return;
                try {
                    const data = JSON.parse(event.data) as {
                        timestamp?: string;
                        message?: string;
                        type?: GridLogEntry['type'];
                    };
                    if (data.message) {
                        logSeqRef.current += 1;
                        setLogs((prev) =>
                            [
                                {
                                    id: Date.now() * 1000 + (logSeqRef.current % 1000),
                                    timestamp: data.timestamp || new Date().toLocaleTimeString(),
                                    message: data.message!,
                                    type: data.type || 'info',
                                },
                                ...prev,
                            ].slice(0, 100)
                        );
                        if (/Filled/i.test(data.message)) {
                            void loadBotsAndTelemetry(false);
                            if (selectedBotId) {
                                void handleSelectBot(selectedBotId, undefined, true);
                            }
                        }
                    }
                } catch {
                    // Ignore invalid JSON
                }
            };
            ws.onclose = () => {
                if (cancelled) return;
                setWsStatus('disconnected');
                reconnectTimer = window.setTimeout(() => {
                    void connectLogsWs();
                }, 4000);
            };
        };

        void connectLogsWs();

        return () => {
            cancelled = true;
            if (reconnectTimer) window.clearTimeout(reconnectTimer);
            if (ws) ws.close();
        };
    }, [selectedBotId]);

    const validateConfig = (): boolean => {
        if (!exchange || !pair) {
            showToast('Please select an Exchange and Asset Pair.', 'warning');
            return false;
        }
        if (upperLimit <= lowerLimit || lowerLimit <= 0) {
            showToast('Upper Limit must be greater than Lower Limit (and > 0).', 'error');
            return false;
        }
        if (gridCount < 2 || gridCount > 100) {
            showToast('Grid Count must be between 2 and 100.', 'error');
            return false;
        }
        if (amountPerGrid < 10) {
            showToast('Amount per Grid must be at least $10.', 'error');
            return false;
        }
        if (!isPaperTrading && !apiKeyId) {
            showToast('Please select an Exchange API Key for Live Capital mode.', 'error');
            return false;
        }
        return true;
    };

    const handleSaveConfig = async (): Promise<number | null> => {
        if (!validateConfig()) return null;

        const payload = {
            pair,
            exchange: exchange.toLowerCase(),
            lower_limit: lowerLimit,
            upper_limit: upperLimit,
            grid_count: gridCount,
            amount_per_grid: amountPerGrid,
            is_paper_trading: isPaperTrading,
            paper_balance_initial: isPaperTrading ? paperBalanceInit : 0,
            api_key_id: isPaperTrading ? null : apiKeyId,
        };

        setIsBusy(true);
        try {
            if (!selectedBotId) {
                const res = await api.post('/grid-bot/', payload);
                const newBotId = res.data.id as number;
                if (isPaperTrading && paperBalanceInit >= 10 && paperBalanceInit !== 10000) {
                    await api.post(`/grid-bot/${newBotId}/reset-paper?amount=${paperBalanceInit}`).catch(() => {});
                }
                await loadBotsAndTelemetry(false);
                await handleSelectBot(newBotId);
                showToast('Grid Bot created!', 'success');
                return newBotId;
            }
            await api.put(`/grid-bot/${selectedBotId}`, payload);
            await loadBotsAndTelemetry(false);
            showToast('Grid Bot configuration updated!', 'success');
            return selectedBotId;
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to save Grid Bot.', 'error');
            return null;
        } finally {
            setIsBusy(false);
        }
    };

    const executeStart = async () => {
        let id = selectedBotId;
        if (!id) {
            const createdId = await handleSaveConfig();
            if (!createdId) return;
            id = createdId;
        } else {
            const savedId = await handleSaveConfig();
            if (!savedId) return;
        }

        setIsBusy(true);
        try {
            await api.post(`/grid-bot/${id}/start`);
            setIsRunning(true);
            setConfirmAction(null);
            addLocalLog(`Started Grid Bot #${id} (${pair} on ${exchange.toUpperCase()}).`, 'success');
            showToast('Grid Bot started!', 'success');
            await loadBotsAndTelemetry(false);
            await handleSelectBot(id, undefined, true);
        } catch (err: any) {
            showToast(err?.response?.data?.detail || err?.response?.data?.message || 'Failed to start Grid Bot.', 'error');
        } finally {
            setIsBusy(false);
        }
    };

    const handleStartClick = () => {
        if (!validateConfig()) return;
        if (!isPaperTrading) {
            setConfirmAction('live-start');
            return;
        }
        void executeStart();
    };

    const handleStop = async () => {
        if (!selectedBotId) return;
        setIsBusy(true);
        try {
            await api.post(`/grid-bot/${selectedBotId}/stop`);
            setIsRunning(false);
            addLocalLog(`Stopped Grid Bot #${selectedBotId}.`, 'warning');
            showToast('Grid Bot stopped.', 'info');
            await loadBotsAndTelemetry(false);
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to stop Grid Bot.', 'error');
        } finally {
            setIsBusy(false);
        }
    };

    const executePanicSell = async () => {
        if (!selectedBotId) return;
        setIsBusy(true);
        try {
            const res = await api.post(`/grid-bot/${selectedBotId}/panic-sell`);
            setIsRunning(false);
            setConfirmAction(null);
            addLocalLog(res.data?.message || 'Panic Sell executed.', 'error');
            showToast(res.data?.message || 'Panic Sell executed!', 'success');
            await loadBotsAndTelemetry(false);
            await handleSelectBot(selectedBotId);
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Panic Sell failed.', 'error');
        } finally {
            setIsBusy(false);
        }
    };

    const executeResetPaper = async () => {
        if (!selectedBotId) return;
        setIsBusy(true);
        try {
            await api.post(`/grid-bot/${selectedBotId}/reset-paper?amount=${paperBalanceInit}`);
            setConfirmAction(null);
            showToast(`Paper wallet reset to $${paperBalanceInit.toLocaleString()}.`, 'success');
            await loadBotsAndTelemetry(false);
            await handleSelectBot(selectedBotId);
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to reset paper wallet.', 'error');
        } finally {
            setIsBusy(false);
        }
    };

    const handleCreateNew = () => {
        setSelectedBotId(null);
        setHasUserEditedBounds(false);
        setIsRunning(false);
        setActiveOrders([]);
        setPaperBalance(10000);
        setPaperBalanceInit(10000);
        setTotalProfit(0);
        setRoi(0);
        setApiKeyId(undefined);
        setLogs([]);
        if (currentPrice > 0) {
            const decimals = currentPrice < 1 ? 6 : currentPrice < 100 ? 4 : 2;
            setLowerLimit(Number((currentPrice * 0.95).toFixed(decimals)));
            setUpperLimit(Number((currentPrice * 1.05).toFixed(decimals)));
        }
    };

    const handleFitChart = useCallback(() => {
        const container = chartContainerRef.current;
        if (chartRef.current && container) {
            const w = Math.floor(container.clientWidth);
            const h = Math.floor(container.clientHeight);
            if (w > 0) {
                if (isPhoneMobileUI && h > 0) {
                    chartRef.current.applyOptions({ width: w, height: h });
                } else {
                    chartRef.current.applyOptions({ width: w });
                }
            }
        }
        chartRef.current?.timeScale().fitContent();
    }, [isPhoneMobileUI]);

    const syncedKeyBalance = useMemo(() => {
        if (!apiKeyId) return null;
        const match = exchangeBalances.find((b) => b.id === apiKeyId);
        return match && !match.error ? match.total_usdt : null;
    }, [apiKeyId, exchangeBalances]);

    const confirmModals = (
        <>
            {/* Glassmorphic Confirmation Modals */}
            <GridConfirmModal
                isOpen={confirmAction === 'panic'}
                title="Emergency Panic Exit"
                description="This immediately stops the Grid Bot, cancels all open grid orders, and market-sells the net tracked position."
                confirmLabel="Execute Panic Sell"
                variant="danger"
                isBusy={isBusy}
                details={[
                    { label: 'Bot', value: `#${selectedBotId} (${pair})` },
                    { label: 'Exchange', value: exchange.toUpperCase() },
                ]}
                onConfirm={() => void executePanicSell()}
                onCancel={() => setConfirmAction(null)}
            />

            <GridConfirmModal
                isOpen={confirmAction === 'reset-paper'}
                title="Reset Paper Wallet"
                description={`Reset your virtual simulation fund to $${paperBalanceInit.toLocaleString()} and cancel open paper orders for this bot?`}
                confirmLabel="Reset Simulation"
                variant="warning"
                isBusy={isBusy}
                onConfirm={() => void executeResetPaper()}
                onCancel={() => setConfirmAction(null)}
            />

            <GridConfirmModal
                isOpen={confirmAction === 'live-start'}
                title="Confirm Live Capital Deployment"
                description="You are about to deploy this Grid Bot using real exchange funds and place live limit orders."
                confirmLabel="Confirm & Launch Live"
                variant="warning"
                isBusy={isBusy}
                details={[
                    { label: 'Pair', value: `${pair} (${exchange.toUpperCase()})` },
                    { label: 'Price Band', value: `$${lowerLimit} – $${upperLimit}` },
                    { label: 'Grid Allocation', value: `${gridCount} × $${amountPerGrid} ($${(gridCount * amountPerGrid).toLocaleString()})` },
                ]}
                onConfirm={() => void executeStart()}
                onCancel={() => setConfirmAction(null)}
            />
        </>
    );

    if (isPhoneMobileUI) {
        return (
            <>
                <MobileGridBotShell
                    bots={bots}
                    selectedBotId={selectedBotId}
                    isRunning={isRunning}
                    isBusy={isBusy}
                    isPaperTrading={isPaperTrading}
                    setIsPaperTrading={setIsPaperTrading}
                    exchange={exchange}
                    setExchange={(val) => {
                        setExchange(val);
                        setHasUserEditedBounds(false);
                    }}
                    pair={pair}
                    setPair={(val) => {
                        setPair(val);
                        setHasUserEditedBounds(false);
                    }}
                    timeframe={timeframe}
                    setTimeframe={setTimeframe}
                    lowerLimit={lowerLimit}
                    setLowerLimit={(v) => {
                        setLowerLimit(v);
                        setHasUserEditedBounds(true);
                    }}
                    upperLimit={upperLimit}
                    setUpperLimit={(v) => {
                        setUpperLimit(v);
                        setHasUserEditedBounds(true);
                    }}
                    gridCount={gridCount}
                    setGridCount={setGridCount}
                    amountPerGrid={amountPerGrid}
                    setAmountPerGrid={setAmountPerGrid}
                    paperBalance={paperBalance}
                    paperBalanceInit={paperBalanceInit}
                    setPaperBalanceInit={setPaperBalanceInit}
                    apiKeyId={apiKeyId}
                    setApiKeyId={setApiKeyId}
                    currentPrice={currentPrice}
                    totalProfit={totalProfit}
                    roi={roi}
                    syncedKeyBalance={syncedKeyBalance}
                    wsStatus={wsStatus}
                    quota={quota}
                    availableExchanges={availableExchanges}
                    availablePairs={availablePairs}
                    isLoadingPairs={isLoadingPairs}
                    pairsError={pairsError}
                    userApiKeys={userApiKeys}
                    activeOrders={activeOrders}
                    logs={logs}
                    chartContainerRef={chartContainerRef}
                    isLoadingChart={isLoadingChart}
                    chartError={chartError}
                    onSelectBot={(id) => void handleSelectBot(id)}
                    onCreateNew={handleCreateNew}
                    onRefreshPairs={() => void loadPairsForExchange(exchange)}
                    onSaveOnly={() => void handleSaveConfig()}
                    onStart={handleStartClick}
                    onStop={() => void handleStop()}
                    onPanicSell={() => setConfirmAction('panic')}
                    onResetPaper={() => setConfirmAction('reset-paper')}
                    onClearLogs={() => setLogs([])}
                    onFitChart={handleFitChart}
                    onNavigateBilling={() => navigate(`${getPathFromView(AppView.SETTINGS)}/billing`)}
                    onNavigateApiKeys={() => navigate(`${getPathFromView(AppView.SETTINGS)}/api-keys`)}
                />
                {confirmModals}
            </>
        );
    }

    return (
        <div className="space-y-6 pb-10 relative min-h-full">
            {/* Ambient Background */}
            <div className="fixed inset-0 z-[-1] pointer-events-none">
                <div className="absolute top-[-10%] right-[-5%] w-[30%] h-[30%] rounded-full bg-cyan-500/10 blur-[120px]" />
                <div className="absolute bottom-[10%] left-[-10%] w-[30%] h-[30%] rounded-full bg-emerald-500/10 blur-[120px]" />
            </div>

            <GridHeader
                bots={bots}
                selectedBotId={selectedBotId}
                isRunning={isRunning}
                isBusy={isBusy}
                isPaperTrading={isPaperTrading}
                pair={pair}
                exchange={exchange}
                currentPrice={currentPrice}
                lowerLimit={lowerLimit}
                upperLimit={upperLimit}
                gridCount={gridCount}
                amountPerGrid={amountPerGrid}
                totalProfit={totalProfit}
                roi={roi}
                paperBalance={paperBalance}
                syncedKeyBalance={syncedKeyBalance}
                wsStatus={wsStatus}
                quota={quota}
                onSelectBot={(id) => void handleSelectBot(id)}
                onCreateNew={handleCreateNew}
                onStart={handleStartClick}
                onStop={() => void handleStop()}
                onPanicSell={() => setConfirmAction('panic')}
                onResetPaper={() => setConfirmAction('reset-paper')}
                onNavigateBilling={() => navigate(`${getPathFromView(AppView.SETTINGS)}/billing`)}
            />

            <div className="grid grid-cols-12 gap-6 items-start">
                <div className="col-span-12 lg:col-span-4">
                    <GridConfigPanel
                        selectedBotId={selectedBotId}
                        isRunning={isRunning}
                        isBusy={isBusy}
                        exchange={exchange}
                        setExchange={(val) => {
                            setExchange(val);
                            setHasUserEditedBounds(false);
                        }}
                        pair={pair}
                        setPair={(val) => {
                            setPair(val);
                            setHasUserEditedBounds(false);
                        }}
                        timeframe={timeframe}
                        setTimeframe={setTimeframe}
                        lowerLimit={lowerLimit}
                        setLowerLimit={(v) => {
                            setLowerLimit(v);
                            setHasUserEditedBounds(true);
                        }}
                        upperLimit={upperLimit}
                        setUpperLimit={(v) => {
                            setUpperLimit(v);
                            setHasUserEditedBounds(true);
                        }}
                        gridCount={gridCount}
                        setGridCount={setGridCount}
                        amountPerGrid={amountPerGrid}
                        setAmountPerGrid={setAmountPerGrid}
                        isPaperTrading={isPaperTrading}
                        setIsPaperTrading={setIsPaperTrading}
                        paperBalanceInit={paperBalanceInit}
                        setPaperBalanceInit={setPaperBalanceInit}
                        apiKeyId={apiKeyId}
                        setApiKeyId={setApiKeyId}
                        currentPrice={currentPrice}
                        availableExchanges={availableExchanges}
                        availablePairs={availablePairs}
                        isLoadingPairs={isLoadingPairs}
                        pairsError={pairsError}
                        userApiKeys={userApiKeys}
                        onRefreshPairs={() => void loadPairsForExchange(exchange)}
                        onSaveOnly={() => void handleSaveConfig()}
                        onStart={handleStartClick}
                        onStop={() => void handleStop()}
                        onNavigateApiKeys={() => navigate(`${getPathFromView(AppView.SETTINGS)}/api-keys`)}
                    />
                </div>

                <div className="col-span-12 lg:col-span-8">
                    <GridChartAndTerminal
                        chartContainerRef={chartContainerRef}
                        pair={pair}
                        exchange={exchange}
                        timeframe={timeframe}
                        currentPrice={currentPrice}
                        lowerLimit={lowerLimit}
                        upperLimit={upperLimit}
                        gridCount={gridCount}
                        amountPerGrid={amountPerGrid}
                        isRunning={isRunning}
                        activeOrders={activeOrders}
                        logs={logs}
                        onClearLogs={() => setLogs([])}
                        onFitChart={handleFitChart}
                        isLoadingChart={isLoadingChart}
                        chartError={chartError}
                    />
                </div>
            </div>

            {confirmModals}
        </div>
    );
};

export default GridBot;
