import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  KeyRound,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
} from 'lucide-react';
import { TradingViewWidget } from '@/components/features/market/TradingViewWidget';
import { ForexBrokerModal } from '@/components/features/forex/ForexBrokerModal';
import { ForexSymbolSelector } from '@/components/features/forex/ForexSymbolSelector';
import { ForexChartCanvas, ForexChartStyle } from '@/components/features/forex/ForexChartCanvas';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import { ForexManualTradeModal } from '@/components/features/forex/ForexManualTradeModal';
import { ForexDeployBotModal } from '@/components/features/forex/ForexDeployBotModal';
import { ForexFloatingTools } from '@/components/features/forex/ForexFloatingTools';
import { ForexPositionsPanel } from '@/components/features/forex/ForexPositionsPanel';
import {
  ForexAccountSnapshot,
  ForexBotRecord,
  ForexBrokerAccount,
  ForexCandleItem,
  ForexLiveTick,
  ForexPendingOrderItem,
  ForexPositionItem,
  ForexTradeRecord,
  HmrPeriodItem,
  forexService,
} from '@/services/forexService';

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

const CORE_WATCHLIST_PAIRS = [
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD',
  'AUD/USD', 'USD/CAD', 'USD/CHF', 'NZD/USD',
  'EUR/GBP', 'EUR/JPY', 'GBP/JPY', 'BTC/USD',
];

const TV_EXCHANGE_MAP: Record<string, string> = {
  oanda: 'OANDA',
  exness: 'FX_IDC',
};

const ForexPairs: React.FC = () => {
  const [broker, setBroker] = useState<string>('exness');
  const [symbol, setSymbol] = useState<string>('EUR/USD');
  const [timeframe, setTimeframe] = useState<string>('15m');
  const [chartStyle, setChartStyle] = useState<ForexChartStyle>('candles');
  const [isTradingViewMode, setIsTradingViewMode] = useState<boolean>(false);
  const [showWatchlist, setShowWatchlist] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Chart Overlays
  const [showEma, setShowEma] = useState<boolean>(true);
  const [showBidAskLines, setShowBidAskLines] = useState<boolean>(true);
  const [showSessions, setShowSessions] = useState<boolean>(true);
  const [showOffDayGaps, setShowOffDayGaps] = useState<boolean>(true);

  // Modals
  const [isBrokerModalOpen, setIsBrokerModalOpen] = useState<boolean>(false);
  const [isManualTradeOpen, setIsManualTradeOpen] = useState<boolean>(false);
  const [isDeployBotOpen, setIsDeployBotOpen] = useState<boolean>(false);

  // Data State
  const [brokerAccounts, setBrokerAccounts] = useState<ForexBrokerAccount[]>([]);
  const [brokersLoaded, setBrokersLoaded] = useState<boolean>(false);
  const [instruments, setInstruments] = useState<string[]>([
    'EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD',
    'AUD/USD', 'USD/CAD', 'USD/CHF', 'NZD/USD',
    'EUR/GBP', 'EUR/JPY', 'GBP/JPY', 'BTC/USD',
  ]);
  const [candles, setCandles] = useState<ForexCandleItem[]>([]);
  const [isSimulatedFeed, setIsSimulatedFeed] = useState<boolean>(true);
  const [ticksBySymbol, setTicksBySymbol] = useState<Record<string, ForexLiveTick>>({});
  const [accountSnap, setAccountSnap] = useState<ForexAccountSnapshot | null>(null);
  const [positions, setPositions] = useState<ForexPositionItem[]>([]);
  const [pendingOrders, setPendingOrders] = useState<ForexPendingOrderItem[]>([]);
  const [hmrPeriods, setHmrPeriods] = useState<HmrPeriodItem[]>([]);
  const [bots, setBots] = useState<ForexBotRecord[]>([]);
  const [tradeHistory, setTradeHistory] = useState<ForexTradeRecord[]>([]);
  const [loadingChart, setLoadingChart] = useState<boolean>(false);
  const [watchlistSearch, setWatchlistSearch] = useState<string>('');

  const wsRef = useRef<WebSocket | null>(null);
  const loadingOlderRef = useRef<boolean>(false);
  const loadStateRef = useRef<() => Promise<void>>(async () => {});

  const activeBrokerAccount =
    brokerAccounts.find((a) => a.broker.toLowerCase() === broker.toLowerCase() && a.is_default) ||
    brokerAccounts.find((a) => a.broker.toLowerCase() === broker.toLowerCase()) ||
    null;

  const loadBrokerAndTerminalState = useCallback(async () => {
    try {
      const [accts, snap, botList, trades] = await Promise.all([
        forexService.listBrokers().catch(() => []),
        forexService.getSnapshot(broker, activeBrokerAccount?.id).catch(() => null),
        forexService.listBots().catch(() => []),
        forexService.listTrades(40).catch(() => []),
      ]);
      setBrokerAccounts(accts);
      setBrokersLoaded(true);
      if (snap) {
        setAccountSnap(snap.account);
        setPositions(snap.positions || []);
        setPendingOrders(snap.orders || []);
        setHmrPeriods(snap.hmr_periods || []);
      }
      setBots(botList);
      setTradeHistory(trades);
    } catch (err) {
      console.error('Failed to load Forex terminal state', err);
    }
  }, [broker, activeBrokerAccount?.id]);

  useEffect(() => {
    loadStateRef.current = loadBrokerAndTerminalState;
  }, [loadBrokerAndTerminalState]);

  useEffect(() => {
    loadBrokerAndTerminalState();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        loadBrokerAndTerminalState();
      }
    }, 15000);
    const onVisChange = () => {
      if (!document.hidden) {
        loadBrokerAndTerminalState();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [loadBrokerAndTerminalState]);

  // Fetch broker instruments
  useEffect(() => {
    if (!brokersLoaded) return;
    forexService
      .getInstruments(broker, activeBrokerAccount?.id)
      .then((list) => {
        if (Array.isArray(list)) {
          const cleaned = list
            .map((s) => String(s || '').trim())
            .filter(Boolean);
          if (cleaned.length > 0) {
            setInstruments(cleaned);
          }
        }
      })
      .catch(() => {});
  }, [brokersLoaded, broker, activeBrokerAccount?.id]);

  // Fetch OHLC candles for Lightweight Charts v5 (span >= 1 full FX week on intraday timeframes so off-day gaps show immediately)
  useEffect(() => {
    if (!brokersLoaded) return;
    let cancelled = false;
    setCandles([]);
    setLoadingChart(true);
    const initialLimit = ['1m', '5m', '15m'].includes(timeframe) ? 550 : 300;
    forexService
      .getCandles({
        broker,
        symbol,
        timeframe,
        limit: initialLimit,
        broker_account_id: activeBrokerAccount?.id,
      })
      .then((res) => {
        if (cancelled) return;
        setCandles(res.candles);
        setIsSimulatedFeed(res.is_simulated);
      })
      .catch((err) => console.error('Candle fetch failed', err))
      .finally(() => {
        if (!cancelled) setLoadingChart(false);
      });
    return () => {
      cancelled = true;
    };
  }, [brokersLoaded, broker, symbol, timeframe, activeBrokerAccount?.id]);

  const handleLoadOlderCandles = useCallback(
    async (oldestTimeSec: number) => {
      if (loadingOlderRef.current) return;
      loadingOlderRef.current = true;
      try {
        const res = await forexService.getCandles({
          broker,
          symbol,
          timeframe,
          limit: 200,
          before: oldestTimeSec,
          broker_account_id: activeBrokerAccount?.id,
        });
        if (res.candles.length > 0) {
          setCandles((prev) => {
            const existing = new Set(prev.map((c) => c.time));
            const older = res.candles.filter((c) => !existing.has(c.time));
            return older.length ? [...older, ...prev] : prev;
          });
        }
      } catch {
      } finally {
        loadingOlderRef.current = false;
      }
    },
    [broker, symbol, timeframe, activeBrokerAccount?.id]
  );

  // Authenticated Forex WebSocket stream (batched & visibility-aware for low mobile/tablet CPU & heat)
  useEffect(() => {
    if (!brokersLoaded) return;
    let disposed = false;
    const pendingTicks: Record<string, ForexLiveTick> = {};
    let pendingSimFlag: boolean | null = null;
    let flushTimer: number | null = null;
    const isTouchOrCompact =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 1280);
    const flushIntervalMs = isTouchOrCompact ? 450 : 250;

    const flushPendingTicks = () => {
      flushTimer = null;
      if (disposed || document.hidden) return;
      const keys = Object.keys(pendingTicks);
      if (keys.length === 0) return;
      const batch = { ...pendingTicks };
      for (const k of keys) delete pendingTicks[k];
      if (pendingSimFlag !== null) {
        setIsSimulatedFeed(pendingSimFlag);
        pendingSimFlag = null;
      }
      setTicksBySymbol((prev) => {
        const next = { ...prev };
        for (const symKey of Object.keys(batch)) {
          const item = batch[symKey];
          const prevBid = prev[symKey] ? parseFloat(prev[symKey].bid) : parseFloat(item.bid);
          const curBid = parseFloat(item.bid);
          next[symKey] = {
            ...item,
            flashClass:
              curBid > prevBid
                ? 'bg-emerald-500/15'
                : curBid < prevBid
                  ? 'bg-rose-500/15'
                  : '',
          };
        }
        return next;
      });
    };

    const scheduleFlush = () => {
      if (flushTimer !== null || document.hidden) return;
      flushTimer = window.setTimeout(flushPendingTicks, flushIntervalMs);
    };

    const onVisibility = () => {
      if (!document.hidden && Object.keys(pendingTicks).length > 0) {
        flushPendingTicks();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const closeSocketSafely = (sock: WebSocket | null) => {
      if (!sock) return;
      sock.onmessage = null;
      if (sock.readyState === WebSocket.CONNECTING) {
        sock.onopen = () => sock.close();
      } else if (sock.readyState === WebSocket.OPEN) {
        sock.close();
      }
    };

    closeSocketSafely(wsRef.current);
    wsRef.current = null;

    forexService
      .buildMarketWsUrl(broker, symbol, activeBrokerAccount?.id)
      .then((wsUrl) => {
        if (disposed || !wsUrl) return;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        ws.onmessage = (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            if (payload.type === 'tick_update' && Array.isArray(payload.data)) {
              pendingSimFlag = Boolean(payload.is_simulated);
              for (const item of payload.data as ForexLiveTick[]) {
                pendingTicks[item.symbol] = item;
              }
              scheduleFlush();
            } else if (payload.type === 'broker_event') {
              const evType = payload.event?.event_type;
              if (evType === 'hmr_snapshot' && Array.isArray(payload.event?.periods)) {
                setHmrPeriods(payload.event.periods);
              } else if (evType === 'transaction_event') {
                loadStateRef.current();
              }
            }
          } catch {}
        };
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      closeSocketSafely(wsRef.current);
      wsRef.current = null;
    };
  }, [brokersLoaded, broker, symbol, activeBrokerAccount?.id]);

  const handleEmergencyStop = useCallback(async () => {
    if (!window.confirm('Halt all active Forex bots immediately?')) return;
    await forexService.emergencyStopAll();
    loadStateRef.current();
  }, []);

  const handleOpenManualTrade = useCallback(() => setIsManualTradeOpen(true), []);
  const handleOpenDeployBot = useCallback(() => setIsDeployBotOpen(true), []);
  const handleToggleEma = useCallback(() => setShowEma((v) => !v), []);
  const handleToggleBidAskLines = useCallback(() => setShowBidAskLines((v) => !v), []);
  const handleToggleSessions = useCallback(() => setShowSessions((v) => !v), []);
  const handleToggleOffDayGaps = useCallback(() => setShowOffDayGaps((v) => !v), []);

  const currentTick = ticksBySymbol[symbol] || null;
  const normalizedSearch = watchlistSearch.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
  const prioritizedWatchlistSymbols = (() => {
    const allPool = Array.from(new Set([...CORE_WATCHLIST_PAIRS, ...instruments]));
    if (normalizedSearch) {
      const compact = normalizedSearch.replace('/', '');
      return allPool
        .filter((s) => {
          const u = s.toUpperCase();
          return u.includes(normalizedSearch) || u.replace('/', '').includes(compact);
        })
        .slice(0, 24);
    }
    const base: string[] = [];
    if (symbol && !base.includes(symbol)) base.push(symbol);
    for (const pair of CORE_WATCHLIST_PAIRS) {
      if (!base.includes(pair)) base.push(pair);
    }
    for (const pair of instruments) {
      if (base.length >= 14) break;
      if (!base.includes(pair)) base.push(pair);
    }
    return base.slice(0, 14);
  })();

  const watchlistEntries = prioritizedWatchlistSymbols.map((sym) => ({
    symbol: sym,
    tick: ticksBySymbol[sym] || null,
  }));

  return (
    <div
      className={`flex flex-col gap-3 ${
        isFullscreen ? 'fixed inset-0 z-[8500] bg-[#050811] p-3' : 'h-full min-h-[calc(100vh-110px)]'
      }`}
    >
      {/* Top Pro Terminal Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#070b14] border border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowWatchlist((v) => !v)}
            className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            title={showWatchlist ? 'Hide Watchlist' : 'Show Watchlist'}
          >
            {showWatchlist ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          <ForexSymbolSelector
            broker={broker}
            symbol={symbol}
            instruments={instruments}
            ticksBySymbol={ticksBySymbol}
            onBrokerChange={(nextBroker) => {
              setTicksBySymbol({});
              setBroker(nextBroker);
            }}
            onSymbolChange={setSymbol}
          />

          {/* Timeframe Pills */}
          <div className="flex items-center gap-0.5 p-1 rounded-xl bg-black/40 border border-white/10">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                  timeframe === tf
                    ? 'bg-[#D4AF37] text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Dual Chart Toggle: Pro Lightweight Chart <-> TradingView iframe */}
          <div className="flex items-center gap-0.5 p-1 rounded-xl bg-black/40 border border-white/10">
            <button
              type="button"
              onClick={() => setIsTradingViewMode(false)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                !isTradingViewMode
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              ⚡ Pro FX Chart
            </button>
            <button
              type="button"
              onClick={() => setIsTradingViewMode(true)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                isTradingViewMode
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              📈 TradingView
            </button>
          </div>

          {/* Chart Style Switcher (Candles / Heikin Ashi / Bars / Line) */}
          {!isTradingViewMode && (
            <div className="flex items-center gap-0.5 p-1 rounded-xl bg-black/40 border border-white/10">
              {(
                [
                  ['candles', 'Candles'],
                  ['heikin_ashi', 'Heikin Ashi'],
                  ['bars', 'Bars'],
                  ['line', 'Line'],
                ] as [ForexChartStyle, string][]
              ).map(([styleId, label]) => (
                <button
                  key={styleId}
                  type="button"
                  onClick={() => setChartStyle(styleId)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                    chartStyle === styleId
                      ? 'bg-[#D4AF37]/25 text-[#D4AF37] border border-[#D4AF37]/40'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Status & Broker Vault */}
        <div className="flex flex-wrap items-center gap-2">
          {accountSnap && (
            <div className="hidden xl:flex items-center gap-3 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] font-mono">
              <span className="text-slate-400">
                Bal <b className="text-white">${accountSnap.balance.toFixed(2)}</b>
              </span>
              <span className="text-slate-400">
                Eq <b className="text-emerald-400">${accountSnap.equity.toFixed(2)}</b>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                  accountSnap.is_simulated || isSimulatedFeed
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {accountSnap.is_simulated ? 'PAPER / SIM' : `${accountSnap.broker.toUpperCase()} LIVE`}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsBrokerModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/40 text-[#D4AF37] text-[11px] font-mono font-bold cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              {activeBrokerAccount
                ? `${activeBrokerAccount.broker.toUpperCase()} (${activeBrokerAccount.environment})`
                : 'Connect Broker'}
            </span>
          </button>

          <button
            type="button"
            onClick={loadBrokerAndTerminalState}
            className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
            title="Refresh Terminal State"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 hover:text-white cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Terminal'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3">
        {showWatchlist && (
          <div className="w-full lg:w-64 shrink-0 flex flex-col gap-3">
            <div className="flex-1 rounded-2xl bg-[#070b14] border border-white/10 p-3 overflow-y-auto custom-scrollbar">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#D4AF37]" /> Watchlist ({broker.toUpperCase()})
                </h3>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
              </div>
              <input
                type="text"
                value={watchlistSearch}
                onChange={(e) => setWatchlistSearch(e.target.value)}
                placeholder={`Filter ${instruments.length} pairs...`}
                className="w-full mb-2 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 text-[11px] font-mono text-white placeholder:text-slate-500 focus:border-[#D4AF37]/60 outline-none"
              />
              <div className="space-y-1">
                {watchlistEntries.length === 0 ? (
                  <div className="py-6 text-center text-[11px] font-mono text-slate-500">
                    No matching pairs found
                  </div>
                ) : (
                  watchlistEntries.map(({ symbol: pair, tick }) => (
                    <button
                      key={pair}
                      type="button"
                      onClick={() => setSymbol(pair)}
                      className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                        pair === symbol
                          ? 'bg-[#D4AF37]/15 border-[#D4AF37]/40'
                          : 'bg-white/[0.02] border-transparent hover:bg-white/5'
                      } ${tick?.flashClass || ''}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-mono font-bold ${pair === symbol ? 'text-[#D4AF37]' : 'text-white'}`}>
                          {pair}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-slate-400">
                          {tick ? `${tick.spread}p` : '-'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono mt-1">
                        <span className="text-rose-400">{tick ? formatExnessPrice(tick.bid, pair) : '—'}</span>
                        <span className="text-emerald-400">{tick ? formatExnessPrice(tick.ask, pair) : '—'}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-amber-500/5 border border-amber-500/20">
              <div className="flex items-center gap-1.5 text-amber-400 text-xs font-bold mb-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Spread &amp; HMR Guard</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Current spread:{' '}
                <strong className="text-emerald-400 font-mono">
                  {currentTick ? `${currentTick.spread} pips` : 'Syncing...'}
                </strong>
                . {hmrPeriods.length > 0 ? `${hmrPeriods.length} active HMR window(s).` : 'No HMR restrictions active.'}
              </p>
            </div>
          </div>
        )}

        {/* Chart + Positions Stack */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-3">
          <div className="flex-1 min-h-[460px] flex flex-col rounded-2xl border border-white/10 overflow-hidden relative bg-[#050811]">
            {loadingChart && !isTradingViewMode && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-black/75 border border-white/15 text-[10px] font-mono text-[#D4AF37]">
                Loading {broker.toUpperCase()} {symbol} candles...
              </div>
            )}
            {isTradingViewMode ? (
              <TradingViewWidget
                symbol={symbol.replace('/', '')}
                interval={timeframe}
                exchange={
                  symbol.startsWith('BTC/') || symbol.startsWith('ETH/')
                    ? 'COINBASE'
                    : TV_EXCHANGE_MAP[broker.toLowerCase()] || 'FX_IDC'
                }
                theme="dark"
              />
            ) : (
              <ForexChartCanvas
                broker={broker}
                symbol={symbol}
                timeframe={timeframe}
                chartStyle={chartStyle}
                candles={candles}
                liveTick={currentTick}
                openPositions={positions}
                showEma={showEma}
                showBidAskLines={showBidAskLines}
                showSessions={showSessions}
                showOffDayGaps={showOffDayGaps}
                onLoadOlderCandles={handleLoadOlderCandles}
              />
            )}
          </div>

          <ForexPositionsPanel
            broker={broker}
            brokerAccountId={activeBrokerAccount?.id}
            positions={positions}
            pendingOrders={pendingOrders}
            bots={bots}
            tradeHistory={tradeHistory}
            hmrPeriods={hmrPeriods}
            onRefresh={loadBrokerAndTerminalState}
          />
        </div>
      </div>

      {/* Floating Dock & Draggable Modals */}
      <ForexFloatingTools
        onOpenManualTrade={handleOpenManualTrade}
        onOpenDeployBot={handleOpenDeployBot}
        onEmergencyStop={handleEmergencyStop}
        showEma={showEma}
        onToggleEma={handleToggleEma}
        showBidAskLines={showBidAskLines}
        onToggleBidAskLines={handleToggleBidAskLines}
        showSessions={showSessions}
        onToggleSessions={handleToggleSessions}
        showOffDayGaps={showOffDayGaps}
        onToggleOffDayGaps={handleToggleOffDayGaps}
      />

      <ForexManualTradeModal
        isOpen={isManualTradeOpen}
        onClose={() => setIsManualTradeOpen(false)}
        broker={broker}
        symbol={symbol}
        liveTick={currentTick}
        accountBalance={accountSnap?.balance ?? 10000}
        brokerAccounts={brokerAccounts}
        selectedBrokerAccountId={activeBrokerAccount?.id}
        onOrderExecuted={loadBrokerAndTerminalState}
      />

      <ForexDeployBotModal
        isOpen={isDeployBotOpen}
        onClose={() => setIsDeployBotOpen(false)}
        broker={broker}
        symbol={symbol}
        timeframe={timeframe}
        brokerAccounts={brokerAccounts}
        onDeploySuccess={() => loadBrokerAndTerminalState()}
      />

      <ForexBrokerModal
        isOpen={isBrokerModalOpen}
        onClose={() => setIsBrokerModalOpen(false)}
        accounts={brokerAccounts}
        onRefresh={loadBrokerAndTerminalState}
      />
    </div>
  );
};

export default ForexPairs;
