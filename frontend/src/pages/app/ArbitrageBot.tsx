/**
 * File: frontend/src/pages/app/ArbitrageBot.tsx
 * Description: SaaS Arbitrage Execution Workspace wired strictly to real backend APIs & WebSocket telemetry.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '@/services/api';
import { getDashboardSummary, type QuotaSummary } from '@/services/dashboard';
import { fetchExchangeBalance, type ExchangeBalanceResult } from '@/services/settings';
import { useMarketStore } from '@/store/marketStore';
import { useToast } from '@/context/ToastContext';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';

import ArbitrageHeader from '@/components/features/arbitrage/ArbitrageHeader';
import ArbitrageConfigPanel from '@/components/features/arbitrage/ArbitrageConfigPanel';
import SpreadTelemetryPanel from '@/components/features/arbitrage/SpreadTelemetryPanel';
import ArbitrageTerminalAndRadar from '@/components/features/arbitrage/ArbitrageTerminalAndRadar';
import LiveTradingConfirmModal from '@/components/features/arbitrage/LiveTradingConfirmModal';
import { MobileArbitrageBotShell } from '@/components/features/arbitrage/MobileArbitrageBotShell';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import type {
    ApiKeyItem,
    ArbitrageOpportunityItem,
    LogEntry,
    SpreadSample,
    WsConnectionStatus,
} from '@/components/features/arbitrage/types';

const ArbitrageBot: React.FC = () => {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const { globalExchange, globalSymbol } = useMarketStore();

    // Engine & Session State
    const [isRunning, setIsRunning] = useState(false);
    const [isStarting, setIsStarting] = useState(false);
    const [isStopping, setIsStopping] = useState(false);
    const [isLiveConfirmOpen, setIsLiveConfirmOpen] = useState(false);
    const [hasHydrated, setHasHydrated] = useState(false);
    const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');

    // Backend Data State (Zero Mock Data)
    const [apiProfiles, setApiProfiles] = useState<Record<string, string[]>>({});
    const [exchangeDbNameMap, setExchangeDbNameMap] = useState<Record<string, string>>({});
    const [connectedExchanges, setConnectedExchanges] = useState<string[]>([]);
    const [publicExchanges, setPublicExchanges] = useState<string[]>([]);
    const [exchangeBalances, setExchangeBalances] = useState<ExchangeBalanceResult[]>([]);
    const [quota, setQuota] = useState<QuotaSummary | null>(null);

    const [availablePairs, setAvailablePairs] = useState<string[]>([]);
    const [isLoadingPairs, setIsLoadingPairs] = useState(false);
    const [pairsError, setPairsError] = useState<string | null>(null);

    // Configuration State
    const [strategy, setStrategy] = useState('Spatial Arbitrage');
    const [exchangeA, setExchangeA] = useState(globalExchange || 'binance');
    const [exchangeB, setExchangeB] = useState('');
    const [apiKeyA, setApiKeyA] = useState('');
    const [apiKeyB, setApiKeyB] = useState('');
    const [pair, setPair] = useState(globalSymbol || 'BTC/USDT');
    const [mode, setMode] = useState<'auto' | 'manual'>('manual');
    const [isPaperTrading, setIsPaperTrading] = useState(true);
    const [autoBalance, setAutoBalance] = useState(false);
    const [minSpread, setMinSpread] = useState<number>(0.5);
    const [tradeSize, setTradeSize] = useState<number>(100);
    const [feeExA, setFeeExA] = useState<number>(0.1);
    const [feeExB, setFeeExB] = useState<number>(0.1);
    const [trailingStop, setTrailingStop] = useState<number>(2.5);
    const [isTrailingStopEnabled, setIsTrailingStopEnabled] = useState(false);
    const [sorThreshold, setSorThreshold] = useState<number>(1000);
    const [isSorEnabled, setIsSorEnabled] = useState(false);

    // Live Telemetry State (Driven purely by WebSocket events)
    const [spread, setSpread] = useState<number>(0);
    const [livePriceA, setLivePriceA] = useState<number | null>(null);
    const [livePriceB, setLivePriceB] = useState<number | null>(null);
    const [spreadHistory, setSpreadHistory] = useState<SpreadSample[]>([]);
    const [sessionTradesCount, setSessionTradesCount] = useState(0);
    const [sessionRealizedPnl, setSessionRealizedPnl] = useState(0);
    const [virtualBalance, setVirtualBalance] = useState<number | null>(null);
    const [logs, setLogs] = useState<LogEntry[]>([]);

    // Live Opportunity Radar State
    const [opportunities, setOpportunities] = useState<ArbitrageOpportunityItem[]>([]);
    const [isLoadingOpportunities, setIsLoadingOpportunities] = useState(false);
    const [opportunitiesError, setOpportunitiesError] = useState<string | null>(null);

    const wsRef = useRef<WebSocket | null>(null);
    const reconnectTimerRef = useRef<number | null>(null);
    const logSeqRef = useRef(0);

    const addLog = useCallback(
        (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
            logSeqRef.current += 1;
            const entry: LogEntry = {
                id: Date.now() * 1000 + (logSeqRef.current % 1000),
                timestamp: new Date().toLocaleTimeString(),
                message,
                type,
            };
            setLogs((prev) => [...prev, entry].slice(-150));
        },
        []
    );

    // Effective exchange options: Paper Mode can use any backend-supported CCXT exchange; Live Mode requires API keys
    const availableExchanges = useMemo(() => {
        if (isPaperTrading) {
            return Array.from(new Set([...connectedExchanges, ...publicExchanges]));
        }
        return connectedExchanges;
    }, [isPaperTrading, connectedExchanges, publicExchanges]);

    // 1. Hydrate real API keys, supported exchanges, saved bot status, quota, and balances
    useEffect(() => {
        let alive = true;

        const hydrateWorkspace = async () => {
            const [keysRes, exchangesRes, summaryRes, balancesRes] = await Promise.allSettled([
                api.get<ApiKeyItem[]>('/users/api-keys'),
                api.get<string[]>('/market-data/exchanges'),
                getDashboardSummary('1M'),
                fetchExchangeBalance(),
            ]);

            if (!alive) return;

            let connectedList: string[] = [];
            if (keysRes.status === 'fulfilled' && Array.isArray(keysRes.value.data)) {
                const profiles: Record<string, string[]> = {};
                const dbNames: Record<string, string> = {};
                const exSet = new Set<string>();
                keysRes.value.data.forEach((k) => {
                    if (k.is_enabled) {
                        const normEx = k.exchange.toLowerCase();
                        exSet.add(normEx);
                        if (!dbNames[normEx]) dbNames[normEx] = k.exchange;
                        if (!profiles[normEx]) profiles[normEx] = [];
                        profiles[normEx].push(k.name);
                    }
                });
                connectedList = Array.from(exSet);
                setConnectedExchanges(connectedList);
                setExchangeDbNameMap(dbNames);
                setApiProfiles(profiles);
            } else {
                addLog('Failed to load API keys from backend.', 'error');
            }

            let supportedList: string[] = [];
            if (exchangesRes.status === 'fulfilled' && Array.isArray(exchangesRes.value.data)) {
                supportedList = exchangesRes.value.data.map((e) => String(e).toLowerCase());
                setPublicExchanges(supportedList);
            }

            if (balancesRes.status === 'fulfilled' && Array.isArray(balancesRes.value)) {
                setExchangeBalances(balancesRes.value);
            }

            let hydratedRunning = false;
            if (summaryRes.status === 'fulfilled' && summaryRes.value) {
                setQuota(summaryRes.value.quota ?? null);
                const arbSummary = summaryRes.value.bots?.find((b) => b.engine === 'arbitrage');
                if (arbSummary) {
                    const active = arbSummary.status === 'active';
                    hydratedRunning = active;
                    setIsRunning(active);
                    setIsPaperTrading(Boolean(arbSummary.is_paper_trading));
                    if (arbSummary.market) setPair(arbSummary.market);
                    if (arbSummary.trade_value > 0) setTradeSize(arbSummary.trade_value);
                    if (arbSummary.strategy?.includes('↔')) {
                        const [a, b] = arbSummary.strategy.split('↔').map((s) => s.trim().toLowerCase());
                        if (a) setExchangeA(a);
                        if (b) setExchangeB(b);
                    }
                }
            }

            // Pick sensible initial exchanges if none set by saved bot
            if (!hydratedRunning) {
                const pool = Array.from(new Set([...connectedList, ...supportedList]));
                if (pool.length > 0) {
                    setExchangeA((prev) => (prev && pool.includes(prev.toLowerCase()) ? prev : pool[0]));
                    setExchangeB((prev) => {
                        if (prev && pool.includes(prev.toLowerCase())) return prev;
                        return pool.length > 1 ? pool[1] : pool[0];
                    });
                }
            }
            if (alive) setHasHydrated(true);
        };

        void hydrateWorkspace();
        return () => {
            alive = false;
        };
    }, [addLog]);

    // Keep exchangeA/B valid when switching between Paper Mode & Live Capital
    useEffect(() => {
        if (!hasHydrated) return;
        if (availableExchanges.length === 0) {
            if (!isPaperTrading) {
                setExchangeA('');
                setExchangeB('');
            }
            return;
        }
        if (!availableExchanges.includes(exchangeA)) {
            setExchangeA(availableExchanges[0]);
        }
        if (!availableExchanges.includes(exchangeB)) {
            setExchangeB(availableExchanges.length > 1 ? availableExchanges[1] : availableExchanges[0]);
        }
    }, [hasHydrated, availableExchanges, exchangeA, exchangeB, isPaperTrading]);

    // Sync default API key labels when exchangeA / exchangeB changes
    useEffect(() => {
        const keysForA = apiProfiles[exchangeA] || [];
        setApiKeyA((prev) => (prev && keysForA.includes(prev) ? prev : keysForA[0] || ''));
    }, [exchangeA, apiProfiles]);

    useEffect(() => {
        const keysForB = apiProfiles[exchangeB] || [];
        setApiKeyB((prev) => (prev && keysForB.includes(prev) ? prev : keysForB[0] || ''));
    }, [exchangeB, apiProfiles]);

    // 2. Fetch Real Common Pairs for Exchange A & B
    const loadCommonPairs = useCallback(async () => {
        if (!exchangeA) {
            setAvailablePairs([]);
            return;
        }
        setIsLoadingPairs(true);
        setPairsError(null);
        try {
            const endpoint =
                exchangeA && exchangeB && exchangeA !== exchangeB
                    ? `/market-data/common-pairs?exchange_a=${encodeURIComponent(
                        exchangeA.toLowerCase()
                    )}&exchange_b=${encodeURIComponent(exchangeB.toLowerCase())}`
                    : `/market-data/markets/${encodeURIComponent(exchangeA.toLowerCase())}`;

            const response = await api.get<string[]>(endpoint);
            const rawPairs = Array.isArray(response.data) ? response.data : [];

            const usdtPairs = rawPairs.filter((p) => p.endsWith('/USDT') || p.endsWith('/USD'));
            const otherPairs = rawPairs.filter((p) => !p.endsWith('/USDT') && !p.endsWith('/USD'));
            const finalPairs = [...usdtPairs, ...otherPairs];

            setAvailablePairs(finalPairs);
            if (finalPairs.length === 0) {
                setPairsError('No common tradable pairs returned for these venues.');
            } else if (!finalPairs.includes(pair)) {
                setPair(finalPairs[0]);
            }
        } catch (err: any) {
            setAvailablePairs([]);
            setPairsError(err?.response?.data?.detail || 'Failed to load tradable pairs from market data API.');
        } finally {
            setIsLoadingPairs(false);
        }
    }, [exchangeA, exchangeB, pair]);

    useEffect(() => {
        if (!hasHydrated) return;
        void loadCommonPairs();
    }, [hasHydrated, exchangeA, exchangeB]);

    // 3. Fetch Live Divergence Opportunities from Real Backend Scanner
    const loadOpportunities = useCallback(async () => {
        const targetExchange = (exchangeA || 'binance').toLowerCase();
        setIsLoadingOpportunities(true);
        setOpportunitiesError(null);
        try {
            const res = await api.get<ArbitrageOpportunityItem[]>('/sentiment/arbitrage-opportunities', {
                params: { exchange_id: targetExchange, sensitivity: 2.5 },
            });
            setOpportunities(Array.isArray(res.data) ? res.data : []);
        } catch {
            setOpportunities([]);
            setOpportunitiesError('Unable to reach live opportunity scanner right now.');
        } finally {
            setIsLoadingOpportunities(false);
        }
    }, [exchangeA]);

    useEffect(() => {
        void loadOpportunities();
    }, [loadOpportunities]);

    // 4. Authenticated WebSocket Telemetry with Auto-Reconnect
    useEffect(() => {
        let unmounted = false;

        const connectWs = async () => {
            if (unmounted) return;
            setWsStatus('connecting');
            const wsUrlWithToken = await buildAuthenticatedWsUrl('/api/v1/arbitrage/ws/logs');
            if (!wsUrlWithToken || unmounted) {
                setWsStatus('disconnected');
                return;
            }

            const socket = new WebSocket(wsUrlWithToken);
            wsRef.current = socket;

            socket.onopen = () => {
                if (!unmounted) setWsStatus('connected');
            };

            socket.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data) as {
                        message?: string;
                        type?: 'info' | 'success' | 'warning' | 'error';
                    };
                    const msg = data.message || '';
                    if (!msg) return;

                    addLog(msg, data.type || 'info');

                    // Parse real heartbeat: "💓 Heartbeat: binance($64120.5) vs kraken($64310.0) | Spread: 0.2955%"
                    const hbMatch = msg.match(
                        /Heartbeat:\s*\S+\(\$([\d,.]+)\)\s*vs\s*\S+\(\$([\d,.]+)\)\s*\|\s*Spread:\s*([-\d.]+)%/i
                    );
                    if (hbMatch) {
                        const pA = parseFloat(hbMatch[1].replace(/,/g, ''));
                        const pB = parseFloat(hbMatch[2].replace(/,/g, ''));
                        const sp = parseFloat(hbMatch[3]);
                        if (Number.isFinite(pA)) setLivePriceA(pA);
                        if (Number.isFinite(pB)) setLivePriceB(pB);
                        if (Number.isFinite(sp)) {
                            setSpread(sp);
                            setSpreadHistory((prev) =>
                                [
                                    ...prev,
                                    {
                                        time: new Date().toLocaleTimeString([], {
                                            hour12: false,
                                            hour: '2-digit',
                                            minute: '2-digit',
                                            second: '2-digit',
                                        }),
                                        spread: sp,
                                        priceA: pA,
                                        priceB: pB,
                                    },
                                ].slice(-40)
                            );
                        }
                    } else if (msg.includes('Spread:')) {
                        const spMatch = msg.match(/Spread:\s*([-\d.]+)%/);
                        if (spMatch) {
                            const sp = parseFloat(spMatch[1]);
                            if (Number.isFinite(sp)) setSpread(sp);
                        }
                    }

                    // Parse Paper Trade execution profit & virtual balance
                    const paperMatch = msg.match(
                        /Profit:\s*\$([-\d.]+)\s*\|\s*Virtual Balance:\s*\$([\d,.]+)/i
                    );
                    if (paperMatch) {
                        const pnl = parseFloat(paperMatch[1]);
                        const vBal = parseFloat(paperMatch[2].replace(/,/g, ''));
                        setSessionTradesCount((c) => c + 1);
                        if (Number.isFinite(pnl)) setSessionRealizedPnl((p) => p + pnl);
                        if (Number.isFinite(vBal)) setVirtualBalance(vBal);
                    } else if (/REAL SOLD/i.test(msg)) {
                        setSessionTradesCount((c) => c + 1);
                    }

                    if (/Engine Stopped|PANIC BUTTON ACTIVATED|STOP LOSS EXECUTED/i.test(msg)) {
                        setIsRunning(false);
                    }
                } catch {
                    addLog(String(event.data), 'info');
                }
            };

            socket.onclose = () => {
                if (unmounted) return;
                setWsStatus('disconnected');
                reconnectTimerRef.current = window.setTimeout(() => {
                    void connectWs();
                }, 4000);
            };
        };

        void connectWs();

        return () => {
            unmounted = true;
            if (reconnectTimerRef.current) {
                window.clearTimeout(reconnectTimerRef.current);
            }
            if (wsRef.current) {
                wsRef.current.close();
            }
        };
    }, [addLog]);

    // Real Calculation Logic
    const totalFees = feeExA + feeExB;
    const estNetSpread = minSpread - totalFees;
    const estProfit = tradeSize * (estNetSpread / 100);
    const isProfitable = estNetSpread > 0;

    const balanceA = useMemo(
        () =>
            exchangeBalances.find(
                (b) => b.exchange?.toLowerCase() === exchangeA?.toLowerCase() && b.name === apiKeyA
            ),
        [exchangeBalances, exchangeA, apiKeyA]
    );
    const balanceB = useMemo(
        () =>
            exchangeBalances.find(
                (b) => b.exchange?.toLowerCase() === exchangeB?.toLowerCase() && b.name === apiKeyB
            ),
        [exchangeBalances, exchangeB, apiKeyB]
    );

    const syncedTotalEquity = useMemo(() => {
        if (exchangeBalances.length === 0) return null;
        return exchangeBalances.reduce((acc, b) => acc + (b.error ? 0 : b.total_usdt || 0), 0);
    }, [exchangeBalances]);

    const executeStart = async () => {
        if (!exchangeA || !exchangeB || !pair) {
            showToast('Select both Source A, Target B, and an Asset Pair.', 'warning');
            return;
        }
        if (!Number.isFinite(tradeSize) || tradeSize <= 0) {
            showToast('Trade size must be greater than $0.', 'warning');
            return;
        }
        if (!isPaperTrading && (!apiKeyA || !apiKeyB)) {
            addLog('Error: Live Capital mode requires valid API keys for both exchanges.', 'error');
            showToast('Please connect API keys in Settings for Live Capital mode.', 'error');
            return;
        }
        if (exchangeA === exchangeB) {
            addLog('Warning: Source A and Target B exchanges are identical.', 'warning');
        }

        const payload = {
            strategy,
            pair,
            exchange_a: exchangeDbNameMap[exchangeA] || exchangeA,
            api_key_a_label: isPaperTrading ? apiKeyA || null : apiKeyA,
            exchange_b: exchangeDbNameMap[exchangeB] || exchangeB,
            api_key_b_label: isPaperTrading ? apiKeyB || null : apiKeyB,
            mode,
            is_paper_trading: isPaperTrading,
            auto_balance: autoBalance,
            min_spread: minSpread,
            trade_amount: tradeSize,
            trailing_stop_percentage: isTrailingStopEnabled ? trailingStop : 0.0,
            sor_threshold: sorThreshold,
            sor_enabled: isSorEnabled,
        };

        setIsStarting(true);
        setSpreadHistory([]);
        setSessionTradesCount(0);
        setSessionRealizedPnl(0);
        if (isPaperTrading && virtualBalance === null) {
            setVirtualBalance(1000);
        }
        addLog(`Initializing Engine (${isPaperTrading ? 'Paper Mode' : 'Live Capital'})...`, 'info');

        try {
            await api.post('/arbitrage/start', payload);
            setIsRunning(true);
            setIsLiveConfirmOpen(false);
            addLog('Engine started successfully. Streaming live quotes...', 'success');
            showToast('Arbitrage engine initialized!', 'success');
        } catch (error: any) {
            const msg = error?.response?.data?.detail || 'Failed to start arbitrage engine.';
            addLog(`Start Error: ${msg}`, 'error');
            showToast(msg, 'error');
            setIsRunning(false);
        } finally {
            setIsStarting(false);
        }
    };

    const handleStartClick = () => {
        if (!isPaperTrading) {
            if (!apiKeyA || !apiKeyB) {
                showToast('Connect API keys for both exchanges before Live Capital execution.', 'warning');
                return;
            }
            setIsLiveConfirmOpen(true);
            return;
        }
        void executeStart();
    };

    const handleStopClick = async () => {
        setIsStopping(true);
        try {
            await api.post('/arbitrage/stop');
            setIsRunning(false);
            setSpread(0);
            setLivePriceA(null);
            setLivePriceB(null);
            addLog('Engine stop requested.', 'warning');
            showToast('Arbitrage engine stopped.', 'info');
        } catch (error: any) {
            const msg = error?.response?.data?.detail || 'Failed to stop engine.';
            addLog(`Stop Error: ${msg}`, 'error');
            showToast(msg, 'error');
        } finally {
            setIsStopping(false);
        }
    };

    const handleSwapExchanges = () => {
        if (isRunning) return;
        const prevA = exchangeA;
        const prevB = exchangeB;
        setExchangeA(prevB);
        setExchangeB(prevA);
    };

    const handleApplyOpportunityPair = (symbol: string): boolean => {
        if (isRunning) {
            showToast('Stop the running engine before switching pairs.', 'warning');
            return false;
        }
        if (availablePairs.length > 0 && !availablePairs.includes(symbol)) {
            showToast(`${symbol} is not available on both ${exchangeA.toUpperCase()} and ${exchangeB.toUpperCase()}.`, 'warning');
            return false;
        }
        setPair(symbol);
        showToast(`Loaded ${symbol} into Arbitrage Config`, 'success');
        return true;
    };

    const confirmModal = (
        <LiveTradingConfirmModal
            isOpen={isLiveConfirmOpen}
            pair={pair}
            exchangeA={exchangeA}
            exchangeB={exchangeB}
            tradeSize={tradeSize}
            minSpread={minSpread}
            mode={mode}
            isBusy={isStarting}
            onConfirm={() => void executeStart()}
            onCancel={() => setIsLiveConfirmOpen(false)}
        />
    );

    if (isPhoneMobileUI) {
        return (
            <>
                <MobileArbitrageBotShell
                    isRunning={isRunning}
                    isStarting={isStarting}
                    isStopping={isStopping}
                    isPaperTrading={isPaperTrading}
                    setIsPaperTrading={setIsPaperTrading}
                    wsStatus={wsStatus}
                    quota={quota}
                    autoBalance={autoBalance}
                    setAutoBalance={setAutoBalance}
                    strategy={strategy}
                    setStrategy={setStrategy}
                    mode={mode}
                    setMode={setMode}
                    minSpread={minSpread}
                    setMinSpread={setMinSpread}
                    tradeSize={tradeSize}
                    setTradeSize={setTradeSize}
                    feeExA={feeExA}
                    setFeeExA={setFeeExA}
                    feeExB={feeExB}
                    setFeeExB={setFeeExB}
                    isTrailingStopEnabled={isTrailingStopEnabled}
                    setIsTrailingStopEnabled={setIsTrailingStopEnabled}
                    trailingStop={trailingStop}
                    setTrailingStop={setTrailingStop}
                    isSorEnabled={isSorEnabled}
                    setIsSorEnabled={setIsSorEnabled}
                    sorThreshold={sorThreshold}
                    setSorThreshold={setSorThreshold}
                    exchangeA={exchangeA}
                    setExchangeA={setExchangeA}
                    exchangeB={exchangeB}
                    setExchangeB={setExchangeB}
                    apiKeyA={apiKeyA}
                    setApiKeyA={setApiKeyA}
                    apiKeyB={apiKeyB}
                    setApiKeyB={setApiKeyB}
                    pair={pair}
                    setPair={setPair}
                    availableExchanges={availableExchanges}
                    apiProfiles={apiProfiles}
                    availablePairs={availablePairs}
                    isLoadingPairs={isLoadingPairs}
                    pairsError={pairsError}
                    spread={spread}
                    estProfit={estProfit}
                    estNetSpread={estNetSpread}
                    isProfitable={isProfitable}
                    livePriceA={livePriceA}
                    livePriceB={livePriceB}
                    spreadHistory={spreadHistory}
                    balanceA={balanceA}
                    balanceB={balanceB}
                    sessionTradesCount={sessionTradesCount}
                    sessionRealizedPnl={sessionRealizedPnl}
                    virtualBalance={virtualBalance}
                    syncedTotalEquity={syncedTotalEquity}
                    logs={logs}
                    onClearLogs={() => setLogs([])}
                    opportunities={opportunities}
                    isLoadingOpportunities={isLoadingOpportunities}
                    opportunitiesError={opportunitiesError}
                    onRefreshPairs={() => void loadCommonPairs()}
                    onSwapExchanges={handleSwapExchanges}
                    onRefreshOpportunities={() => void loadOpportunities()}
                    onApplyOpportunityPair={handleApplyOpportunityPair}
                    onStartClick={handleStartClick}
                    onStopClick={handleStopClick}
                    onNavigateBilling={() =>
                        navigate(`${getPathFromView(AppView.SETTINGS)}/billing`)
                    }
                    onNavigateApiKeys={() =>
                        navigate(`${getPathFromView(AppView.SETTINGS)}/api-keys`)
                    }
                />
                {confirmModal}
            </>
        );
    }

    return (
        <div className="space-y-6 pb-10 relative min-h-full">
            {/* Ambient Background */}
            <div className="fixed inset-0 z-[-1] pointer-events-none">
                <div className="absolute top-[-10%] right-[-5%] w-[30%] h-[30%] rounded-full bg-violet-500/10 dark:bg-violet-900/10 blur-[120px]" />
                <div className="absolute bottom-[10%] left-[-10%] w-[30%] h-[30%] rounded-full bg-cyan-500/10 dark:bg-cyan-900/10 blur-[120px]" />
            </div>

            {/* Command Header & 4 Live KPIs */}
            <ArbitrageHeader
                isRunning={isRunning}
                isStarting={isStarting}
                isStopping={isStopping}
                isPaperTrading={isPaperTrading}
                wsStatus={wsStatus}
                quota={quota}
                spread={spread}
                minSpread={minSpread}
                estProfit={estProfit}
                estNetSpread={estNetSpread}
                isProfitable={isProfitable}
                livePriceA={livePriceA}
                livePriceB={livePriceB}
                exchangeA={exchangeA}
                exchangeB={exchangeB}
                sessionTradesCount={sessionTradesCount}
                sessionRealizedPnl={sessionRealizedPnl}
                virtualBalance={virtualBalance}
                syncedTotalEquity={syncedTotalEquity}
                onStartClick={handleStartClick}
                onStopClick={handleStopClick}
                onNavigateBilling={() => navigate(`${getPathFromView(AppView.SETTINGS)}/billing`)}
            />

            {/* Main 2-Column Workspace */}
            <div className="grid grid-cols-12 gap-6 items-start">
                {/* Left Column: Config & Risk Studio */}
                <div className="col-span-12 lg:col-span-4">
                    <ArbitrageConfigPanel
                        isRunning={isRunning}
                        isPaperTrading={isPaperTrading}
                        setIsPaperTrading={setIsPaperTrading}
                        autoBalance={autoBalance}
                        setAutoBalance={setAutoBalance}
                        strategy={strategy}
                        setStrategy={setStrategy}
                        mode={mode}
                        setMode={setMode}
                        minSpread={minSpread}
                        setMinSpread={setMinSpread}
                        tradeSize={tradeSize}
                        setTradeSize={setTradeSize}
                        feeExA={feeExA}
                        setFeeExA={setFeeExA}
                        feeExB={feeExB}
                        setFeeExB={setFeeExB}
                        isTrailingStopEnabled={isTrailingStopEnabled}
                        setIsTrailingStopEnabled={setIsTrailingStopEnabled}
                        trailingStop={trailingStop}
                        setTrailingStop={setTrailingStop}
                        isSorEnabled={isSorEnabled}
                        setIsSorEnabled={setIsSorEnabled}
                        sorThreshold={sorThreshold}
                        setSorThreshold={setSorThreshold}
                        exchangeA={exchangeA}
                        setExchangeA={setExchangeA}
                        exchangeB={exchangeB}
                        setExchangeB={setExchangeB}
                        apiKeyA={apiKeyA}
                        setApiKeyA={setApiKeyA}
                        apiKeyB={apiKeyB}
                        setApiKeyB={setApiKeyB}
                        pair={pair}
                        setPair={setPair}
                        availableExchanges={availableExchanges}
                        apiProfiles={apiProfiles}
                        availablePairs={availablePairs}
                        isLoadingPairs={isLoadingPairs}
                        pairsError={pairsError}
                        onRefreshPairs={() => void loadCommonPairs()}
                        onSwapExchanges={handleSwapExchanges}
                        onNavigateApiKeys={() => navigate(`${getPathFromView(AppView.SETTINGS)}/api-keys`)}
                    />
                </div>

                {/* Right Column: Spread Telemetry + System Logs & Radar */}
                <div className="col-span-12 lg:col-span-8 space-y-6">
                    <SpreadTelemetryPanel
                        isRunning={isRunning}
                        isPaperTrading={isPaperTrading}
                        pair={pair}
                        exchangeA={exchangeA}
                        exchangeB={exchangeB}
                        apiKeyA={apiKeyA}
                        apiKeyB={apiKeyB}
                        spread={spread}
                        minSpread={minSpread}
                        livePriceA={livePriceA}
                        livePriceB={livePriceB}
                        spreadHistory={spreadHistory}
                        balanceA={balanceA}
                        balanceB={balanceB}
                    />

                    <ArbitrageTerminalAndRadar
                        logs={logs}
                        onClearLogs={() => setLogs([])}
                        opportunities={opportunities}
                        isLoadingOpportunities={isLoadingOpportunities}
                        opportunitiesError={opportunitiesError}
                        exchangeA={exchangeA}
                        onRefreshOpportunities={() => void loadOpportunities()}
                        onApplyOpportunityPair={handleApplyOpportunityPair}
                    />
                </div>
            </div>

            {confirmModal}
        </div>
    );
};

export default ArbitrageBot;
