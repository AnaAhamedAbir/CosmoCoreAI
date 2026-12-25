import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellPlus,
  Check,
  ChevronDown,
  Clock,
  Edit3,
  History,
  LineChart,
  Loader2,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';
import Button from '@/components/common/Button';
import CoinLogo from '@/components/common/CoinLogo';
import { formatCompactVolume, formatLivePrice } from '@/services/sentinelService';
import type {
  ChannelCapabilities,
  LiveTicker,
  SentinelAlert,
  SentinelAlertEvent,
  SentinelEngineHealth,
  SentinelMarket,
  SentinelQuota,
  SentinelWatchlist,
  SentinelWatchlistItem,
} from '@/types/sentinel';

export type MobileSentinelsTab = 'watchlist' | 'sentinels' | 'history';
export type MobileAlertFilter = 'all' | 'active' | 'paused' | 'triggered';

function sanitizeSvgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const MobileRealSparkline: React.FC<{
  closes: number[];
  isPositive: boolean;
  idKey: string;
}> = ({ closes, isPositive, idKey }) => {
  const safeId = `mspark_${sanitizeSvgId(idKey)}`;
  const color = isPositive ? '#10B981' : '#F43F5E';
  const chartData = useMemo(() => closes.map((value) => ({ value })), [closes]);

  if (chartData.length < 2) return null;

  return (
    <div className="h-12 w-full absolute bottom-0 left-0 right-0 opacity-20 pointer-events-none">
      <ResponsiveContainer debounce={200} width="100%" height="100%">
        <AreaChart data={chartData}>
          <defs>
            <linearGradient id={safeId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.55} />
              <stop offset="95%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis domain={['dataMin', 'dataMax']} hide />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.8}
            fill={`url(#${safeId})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

export interface MobileSentinelsShellProps {
  loading: boolean;
  loadError: string | null;
  wsConnected: boolean;
  feedIsLive: boolean;
  watchlists: SentinelWatchlist[];
  selectedWatchlist: SentinelWatchlist | null;
  selectedWatchlistId: number | null;
  setSelectedWatchlistId: (id: number) => void;
  alerts: SentinelAlert[];
  events: SentinelAlertEvent[];
  channels: ChannelCapabilities;
  quota: SentinelQuota;
  engine: SentinelEngineHealth;
  liveTickers: Record<string, LiveTicker>;
  tickFlash: Record<string, 'up' | 'down'>;
  sparklines: Record<string, number[]>;
  alertCounts: {
    all: number;
    active: number;
    paused: number;
    triggered: number;
    history: number;
  };
  busyAction: string | null;
  creatingWatchlist: boolean;
  setCreatingWatchlist: (v: boolean) => void;
  newWatchlistName: string;
  setNewWatchlistName: (v: string) => void;
  renamingWatchlistId: number | null;
  setRenamingWatchlistId: (id: number | null) => void;
  renameValue: string;
  setRenameValue: (v: string) => void;
  onRefresh: () => void;
  onCreateWatchlist: (e: React.FormEvent) => void;
  onRenameWatchlist: (wlId: number) => void;
  onDeleteWatchlist: (wl: SentinelWatchlist) => void;
  onRemoveWatchlistItem: (wlId: number, item: SentinelWatchlistItem) => void;
  onOpenSymbolModal: () => void;
  onOpenCreateAlert: (symbol?: string, market?: SentinelMarket) => void;
  onOpenEditAlert: (alert: SentinelAlert) => void;
  onTogglePause: (alert: SentinelAlert) => void;
  onRearmAlert: (alert: SentinelAlert) => void;
  onDeleteAlert: (alert: SentinelAlert) => void;
  onClearHistory: () => void;
  onOpenChart: (displaySymbol: string) => void;
  onOpenTelegramSettings: () => void;
}

export const MobileSentinelsShell: React.FC<MobileSentinelsShellProps> = ({
  loading,
  loadError,
  wsConnected,
  feedIsLive,
  watchlists,
  selectedWatchlist,
  selectedWatchlistId,
  setSelectedWatchlistId,
  alerts,
  events,
  channels,
  quota,
  engine,
  liveTickers,
  tickFlash,
  sparklines,
  alertCounts,
  busyAction,
  creatingWatchlist,
  setCreatingWatchlist,
  newWatchlistName,
  setNewWatchlistName,
  renamingWatchlistId,
  setRenamingWatchlistId,
  renameValue,
  setRenameValue,
  onRefresh,
  onCreateWatchlist,
  onRenameWatchlist,
  onDeleteWatchlist,
  onRemoveWatchlistItem,
  onOpenSymbolModal,
  onOpenCreateAlert,
  onOpenEditAlert,
  onTogglePause,
  onRearmAlert,
  onDeleteAlert,
  onClearHistory,
  onOpenChart,
  onOpenTelegramSettings,
}) => {
  const [activeTab, setActiveTab] = useState<MobileSentinelsTab>('sentinels');
  const [alertFilter, setAlertFilter] = useState<MobileAlertFilter>('all');
  const [isWatchlistSheetOpen, setIsWatchlistSheetOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  const filteredAlerts = useMemo(() => {
    if (alertFilter === 'all') return alerts;
    if (alertFilter === 'active') return alerts.filter((a) => a.status === 'active');
    if (alertFilter === 'paused') return alerts.filter((a) => a.status === 'paused');
    return alerts.filter((a) => a.status === 'triggered' || a.status === 'expired');
  }, [alerts, alertFilter]);

  return (
    <div className="flex flex-col h-[calc(100dvh-52px)] min-h-0 overflow-hidden bg-slate-50 dark:bg-[#03050a] select-none">
      {/* ── SLIM 2-ROW STICKY PHONE SENTINELS HEADER ── */}
      <header className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-b border-slate-200 dark:border-white/10">
        <div className="h-[2px] w-full bg-gradient-to-r from-emerald-400 via-cyan-500 to-indigo-500" />

        {/* Row 1: Title + Engine Health Pill + Telegram + Refresh + New Sentinel */}
        <div className="px-2.5 pt-2 pb-1.5 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/35 flex items-center justify-center text-emerald-600 dark:text-emerald-300 shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-black tracking-tight text-slate-900 dark:text-white truncate">
                  Sentinels
                </span>
                <button
                  type="button"
                  onClick={() => setIsWatchlistSheetOpen(true)}
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-mono font-black border ${
                    feedIsLive
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                      : wsConnected
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
                  }`}
                >
                  {feedIsLive ? (
                    <>
                      <Wifi className="w-2.5 h-2.5" /> 24/7
                    </>
                  ) : wsConnected ? (
                    <>
                      <Loader2 className="w-2.5 h-2.5 animate-spin" /> SYNC
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-2.5 h-2.5" /> OFF
                    </>
                  )}
                </button>
              </div>
              <span className="block text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate">
                Armed {alertCounts.active}
                {quota.max_active_sentinels !== null ? `/${quota.max_active_sentinels}` : '/∞'} •{' '}
                {quota.plan_tier.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Telegram Shortcut */}
            <button
              type="button"
              onClick={onOpenTelegramSettings}
              className={`px-2 py-1.5 rounded-xl border text-[10px] font-mono font-black flex items-center gap-1 active:scale-95 ${
                channels.telegram_enabled
                  ? 'bg-sky-500/15 border-sky-500/35 text-sky-600 dark:text-sky-300'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300'
              }`}
              title={channels.telegram_enabled ? 'Telegram Active' : 'Connect Telegram'}
            >
              <Send className="w-3 h-3" />
              <span>{channels.telegram_enabled ? 'TG' : 'Link TG'}</span>
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="p-1.5 rounded-xl bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 active:scale-95 disabled:opacity-50"
              aria-label="Refresh sentinels"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* New Sentinel CTA */}
            <button
              type="button"
              onClick={() => onOpenCreateAlert()}
              className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-[10px] font-mono font-black uppercase flex items-center gap-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>
        </div>

        {/* Row 2: Active Watchlist Pill + Quick Telemetry Counters */}
        <div className="px-2.5 pb-2 flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setIsWatchlistSheetOpen(true)}
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200 max-w-[58%]"
          >
            <Activity className="w-3 h-3 text-cyan-500 shrink-0" />
            <span className="truncate">
              {selectedWatchlist ? selectedWatchlist.name : 'Create Watchlist'}
            </span>
            {selectedWatchlist && (
              <span className="text-slate-400">({selectedWatchlist.items.length})</span>
            )}
            <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
          </button>

          <div className="flex items-center gap-1 shrink-0 font-mono text-[9.5px]">
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold">
              {alertCounts.active} Armed
            </span>
            {alertCounts.triggered > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 font-bold">
                {alertCounts.triggered} Hit
              </span>
            )}
          </div>
        </div>
      </header>

      {/* ── SCROLLABLE WORKSPACE BODY ── */}
      <main
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-2.5 pt-2.5 pb-4 space-y-3"
      >
        {/* Honest Error Banner */}
        {loadError && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-rose-500 text-xs min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="truncate">{loadError}</span>
            </div>
            <Button
              variant="secondary"
              onClick={onRefresh}
              className="text-[11px] py-1 px-2.5 rounded-lg shrink-0"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Initial Loading State */}
        {loading && watchlists.length === 0 && alerts.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2.5">
            <Loader2 className="w-7 h-7 animate-spin text-cyan-500" />
            <p className="text-xs font-mono text-center px-6">
              Connecting to Sentinels database &amp; live Binance stream...
            </p>
          </div>
        ) : (
          <>
            {/* ═══════════════════════════════════════════════════════════════
                TAB 1: WATCHLIST (Live Binance Tickers + 24h Sparklines)
               ═══════════════════════════════════════════════════════════════ */}
            {activeTab === 'watchlist' && (
              <div className="space-y-2.5">
                {/* Watchlist Controls Strip */}
                <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3 shadow-sm space-y-2.5">
                  {selectedWatchlist ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsWatchlistSheetOpen(true)}
                        className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-left"
                      >
                        <div className="min-w-0">
                          <span className="block text-[9px] font-mono font-bold uppercase text-slate-400">
                            Active Watchlist ({selectedWatchlist.items.length})
                          </span>
                          <span className="block text-xs font-black text-slate-900 dark:text-white truncate">
                            {selectedWatchlist.name}
                          </span>
                        </div>
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={onOpenSymbolModal}
                        className="px-3 py-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[11px] font-mono font-black flex items-center gap-1 shrink-0 active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Symbol</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingWatchlist(true);
                        setIsWatchlistSheetOpen(true);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white text-xs font-mono font-black flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Create First Watchlist</span>
                    </button>
                  )}
                </div>

                {/* Watchlist Symbol Cards */}
                {!selectedWatchlist ? (
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-dashed border-slate-200 dark:border-white/15 p-6 text-center space-y-2.5">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
                      <Activity className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      No Watchlists Yet
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Create a watchlist to stream real-time Binance Spot &amp; Futures prices, 24h volume, and sparklines.
                    </p>
                  </div>
                ) : selectedWatchlist.items.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-dashed border-slate-200 dark:border-white/15 p-6 text-center space-y-3">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-slate-100 dark:bg-white/5 text-slate-400 flex items-center justify-center">
                      <LineChart className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        &ldquo;{selectedWatchlist.name}&rdquo; is Empty
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Search and add any live Binance Spot or USD-M Perpetual pair.
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      onClick={onOpenSymbolModal}
                      className="rounded-xl text-xs py-2 px-4 inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Live Symbol
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedWatchlist.items.map((item) => {
                      const key = `${item.market}:${item.symbol}`;
                      const ticker = liveTickers[key] || item.ticker;
                      const flash = tickFlash[key];
                      const spark = sparklines[key];
                      const changePct = ticker?.change_percent_24h ?? null;
                      const isPos = (changePct ?? 0) >= 0;

                      return (
                        <div
                          key={item.id}
                          className="relative overflow-hidden rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3 shadow-sm"
                        >
                          {spark && spark.length >= 2 && (
                            <MobileRealSparkline closes={spark} isPositive={isPos} idKey={key} />
                          )}

                          <div className="relative z-10 flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CoinLogo symbol={item.display_symbol} className="w-8 h-8 shrink-0" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onOpenChart(item.display_symbol)}
                                    className="font-black text-sm text-slate-900 dark:text-white truncate"
                                  >
                                    {item.display_symbol}
                                  </button>
                                  <span className="text-[8.5px] font-mono font-black uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300 shrink-0">
                                    {item.market === 'futures' ? 'PERP' : 'SPOT'}
                                  </span>
                                </div>
                                <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                                  Vol {formatCompactVolume(ticker?.quote_volume_24h)}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <p
                                className={`font-mono text-sm font-black transition-colors duration-300 ${
                                  flash === 'up'
                                    ? 'text-emerald-500'
                                    : flash === 'down'
                                    ? 'text-rose-500'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {ticker ? formatLivePrice(ticker.price) : 'Syncing...'}
                              </p>
                              {changePct !== null ? (
                                <p
                                  className={`text-[11px] font-mono font-bold ${
                                    isPos ? 'text-emerald-500' : 'text-rose-500'
                                  }`}
                                >
                                  {isPos ? '+' : ''}
                                  {changePct.toFixed(2)}%
                                </p>
                              ) : (
                                <p className="text-[10px] text-slate-400">—</p>
                              )}
                            </div>
                          </div>

                          <div className="relative z-10 mt-2.5 pt-2 border-t border-slate-100 dark:border-white/5 flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-mono text-slate-400 truncate">
                              {ticker
                                ? `H ${formatLivePrice(ticker.high_24h)} · L ${formatLivePrice(ticker.low_24h)}`
                                : 'Awaiting live tick'}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onOpenChart(item.display_symbol)}
                                className="p-1.5 rounded-lg bg-slate-100/80 dark:bg-white/5 text-slate-600 dark:text-slate-300"
                                title="Open Live Chart"
                              >
                                <LineChart className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenCreateAlert(item.symbol, item.market)}
                                className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300"
                                title={`Arm Sentinel on ${item.display_symbol}`}
                              >
                                <BellPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busyAction === `rm_item_${item.id}`}
                                onClick={() => onRemoveWatchlistItem(selectedWatchlist.id, item)}
                                className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500"
                                title="Remove from Watchlist"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════
                TAB 2: SENTINELS (24/7 Server-Evaluated Alerts)
               ═══════════════════════════════════════════════════════════════ */}
            {activeTab === 'sentinels' && (
              <div className="space-y-2.5">
                {/* Filter Pill Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {(
                    [
                      { id: 'all', label: 'All', count: alertCounts.all },
                      { id: 'active', label: 'Armed', count: alertCounts.active },
                      { id: 'paused', label: 'Paused', count: alertCounts.paused },
                      { id: 'triggered', label: 'Triggered', count: alertCounts.triggered },
                    ] as Array<{ id: MobileAlertFilter; label: string; count: number }>
                  ).map((f) => {
                    const active = alertFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAlertFilter(f.id)}
                        className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-mono font-black flex items-center gap-1.5 border transition-colors ${
                          active
                            ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm'
                            : 'bg-white dark:bg-[#070b14] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>{f.label}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[9.5px] ${
                            active
                              ? 'bg-slate-950/20 text-slate-950'
                              : 'bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300'
                          }`}
                        >
                          {f.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {filteredAlerts.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-3">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
                      <Bell className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        {alerts.length === 0
                          ? 'No Sentinels Armed Yet'
                          : `No ${alertFilter} sentinels`}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {alerts.length === 0
                          ? 'Arm a real-time price, 24h momentum, RSI, SMA Cross, or Volume Spike Sentinel monitored 24/7 on the server.'
                          : 'Switch filters or arm a new Sentinel rule.'}
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      onClick={() => onOpenCreateAlert()}
                      className="rounded-xl text-xs py-2.5 px-4 inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> Arm New Sentinel
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredAlerts.map((alert) => {
                      const key = `${alert.market}:${alert.symbol}`;
                      const liveSnap = liveTickers[key];
                      const livePrice = liveSnap?.price ?? alert.live_price;
                      const isActive = alert.status === 'active';
                      const isPaused = alert.status === 'paused';
                      const isTriggered = alert.status === 'triggered';

                      let distanceLabel: string | null = null;
                      if (
                        livePrice &&
                        livePrice > 0 &&
                        (alert.trigger_type === 'price_above' ||
                          alert.trigger_type === 'price_below')
                      ) {
                        const target = Number(alert.params?.threshold);
                        if (Number.isFinite(target) && target > 0) {
                          const pctDiff = ((target - livePrice) / livePrice) * 100;
                          distanceLabel = `${pctDiff >= 0 ? '+' : ''}${pctDiff.toFixed(2)}%`;
                        }
                      }

                      return (
                        <div
                          key={alert.id}
                          className={`p-3 rounded-2xl border space-y-2.5 shadow-sm ${
                            isTriggered
                              ? 'bg-amber-500/[0.06] border-amber-500/35'
                              : isPaused
                              ? 'bg-white/70 dark:bg-[#070b14]/70 border-slate-200 dark:border-white/10 opacity-85'
                              : 'bg-white dark:bg-[#070b14] border-slate-200 dark:border-white/10'
                          }`}
                        >
                          {/* Top Row */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <CoinLogo symbol={alert.display_symbol} className="w-7 h-7 shrink-0" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => onOpenChart(alert.display_symbol)}
                                    className="font-black text-xs text-slate-900 dark:text-white"
                                  >
                                    {alert.display_symbol}
                                  </button>
                                  <span className="text-[8.5px] font-mono font-bold uppercase px-1 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300">
                                    {alert.market === 'futures' ? 'PERP' : 'SPOT'}
                                  </span>
                                  <span className="text-[8.5px] font-mono font-bold uppercase px-1 py-0.5 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-300">
                                    {alert.frequency === 'rearm'
                                      ? `${alert.cooldown_minutes}m`
                                      : 'Once'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                  <span>Live: {formatLivePrice(livePrice)}</span>
                                  {distanceLabel && isActive && (
                                    <span className="text-cyan-600 dark:text-cyan-400 font-bold">
                                      ({distanceLabel})
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase shrink-0 ${
                                isActive
                                  ? 'bg-emerald-500/15 text-emerald-500'
                                  : isTriggered
                                  ? 'bg-amber-500/15 text-amber-500'
                                  : isPaused
                                  ? 'bg-slate-200 dark:bg-white/10 text-slate-500'
                                  : 'bg-rose-500/15 text-rose-500'
                              }`}
                            >
                              {isActive && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              )}
                              {alert.status}
                            </span>
                          </div>

                          {/* Rule Condition Box */}
                          <p className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-[#050811] border border-slate-200/80 dark:border-white/10 rounded-xl px-2.5 py-2">
                            {alert.condition_label}
                          </p>

                          {alert.note && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 italic line-clamp-2">
                              &ldquo;{alert.note}&rdquo;
                            </p>
                          )}

                          {alert.last_triggered_at && (
                            <p className="text-[10px] text-amber-600 dark:text-amber-400 font-mono">
                              Last hit {formatRelativeTime(alert.last_triggered_at)}
                              {alert.last_triggered_price !== null
                                ? ` @ ${formatLivePrice(alert.last_triggered_price)}`
                                : ''}
                              {alert.trigger_count > 1 ? ` (${alert.trigger_count}x)` : ''}
                            </p>
                          )}

                          {alert.last_error && (
                            <p className="text-[10.5px] text-rose-500">{alert.last_error}</p>
                          )}

                          {/* Channels & Action Controls */}
                          <div className="pt-2 border-t border-slate-100 dark:border-white/5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 flex-wrap">
                              {alert.channels.map((ch) => (
                                <span
                                  key={ch}
                                  className="inline-flex items-center gap-1 text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300"
                                >
                                  {ch === 'in_app' && <Bell className="w-2.5 h-2.5 text-cyan-500" />}
                                  {ch === 'telegram' && <Send className="w-2.5 h-2.5 text-sky-500" />}
                                  {ch === 'email' && (
                                    <Mail className="w-2.5 h-2.5 text-emerald-500" />
                                  )}
                                  {ch === 'in_app'
                                    ? 'App'
                                    : ch === 'telegram'
                                    ? 'TG'
                                    : 'Email'}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {isTriggered || alert.status === 'expired' ? (
                                <button
                                  type="button"
                                  disabled={busyAction === `rearm_${alert.id}`}
                                  onClick={() => onRearmAlert(alert)}
                                  className="px-2 py-1 rounded-lg text-[10px] font-mono font-black bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" /> Re-arm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyAction === `toggle_${alert.id}`}
                                  onClick={() => onTogglePause(alert)}
                                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300"
                                  title={isActive ? 'Pause sentinel' : 'Resume sentinel'}
                                >
                                  {isActive ? (
                                    <Pause className="w-3.5 h-3.5" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => onOpenEditAlert(alert)}
                                className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-300"
                                title="Edit sentinel"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                disabled={busyAction === `del_alert_${alert.id}`}
                                onClick={() => onDeleteAlert(alert)}
                                className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500"
                                title="Delete sentinel"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════
                TAB 3: HISTORY (Permanent Trigger Audit Log)
               ═══════════════════════════════════════════════════════════════ */}
            {activeTab === 'history' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-mono font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Trigger History ({events.length})
                  </span>
                  {events.length > 0 && (
                    <button
                      type="button"
                      disabled={busyAction === 'clear_history'}
                      onClick={onClearHistory}
                      className="text-[11px] font-mono font-bold text-rose-500 flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Clear History
                    </button>
                  )}
                </div>

                {events.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-6 text-center space-y-2.5">
                    <div className="w-11 h-11 mx-auto rounded-2xl bg-slate-100 dark:bg-white/5 text-slate-400 flex items-center justify-center">
                      <History className="w-5 h-5" />
                    </div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      No Trigger Events Yet
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Every time a 24/7 server-side Sentinel fires, its exact price, reading, and delivered channels are permanently logged here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {events.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-3 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 space-y-2 shadow-sm"
                      >
                        <div className="flex items-start gap-2.5">
                          <CoinLogo symbol={ev.display_symbol} className="w-7 h-7 shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                {ev.title}
                              </span>
                              <span className="shrink-0 text-[9.5px] font-mono text-slate-400 flex items-center gap-0.5">
                                <Clock className="w-2.5 h-2.5" />
                                {formatRelativeTime(ev.created_at)}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                              {ev.message}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-white/5">
                          {ev.price !== null ? (
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-50 dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white">
                              {formatLivePrice(ev.price)}
                            </span>
                          ) : (
                            <span />
                          )}
                          <div className="flex items-center gap-1 flex-wrap">
                            {ev.channels_delivered.map((ch) => (
                              <span
                                key={ch}
                                className="text-[9px] font-mono font-black uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                              >
                                {ch === 'in_app' ? 'In-App' : ch}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* ── THUMB-ZONE 3-TAB BOTTOM NAVIGATION DOCK ── */}
      <nav
        aria-label="Sentinels sections"
        className="shrink-0 z-20 bg-white/95 dark:bg-[#070b14]/95 border-t border-slate-200 dark:border-white/10 px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              {
                id: 'watchlist' as const,
                label: 'Watchlist',
                icon: Activity,
                badge: selectedWatchlist ? String(selectedWatchlist.items.length) : null,
              },
              {
                id: 'sentinels' as const,
                label: 'Sentinels',
                icon: Bell,
                badge: alertCounts.all > 0 ? String(alertCounts.all) : null,
              },
              {
                id: 'history' as const,
                label: 'History',
                icon: History,
                badge: alertCounts.history > 0 ? String(alertCounts.history) : null,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-all active:scale-95 ${
                  isActive
                    ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/35 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 border border-transparent'
                }`}
              >
                <div className="relative">
                  <Icon className="w-4 h-4" />
                  {item.badge && (
                    <span
                      className={`absolute -top-1.5 -right-3.5 px-1 min-w-[15px] text-center rounded-full text-[8px] font-mono font-black leading-tight ${
                        isActive
                          ? 'bg-cyan-500 text-slate-950'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className="text-[9.5px] font-mono font-black uppercase tracking-tight leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ── PORTALED FROSTED-GLASS SHEET: WATCHLIST MANAGER & ENGINE HEALTH ── */}
      {isWatchlistSheetOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[99985] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65"
            onClick={() => setIsWatchlistSheetOpen(false)}
          >
            <div
              className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-t-3xl border-t border-x border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 pt-2.5 pb-2 px-4 border-b border-slate-200/80 dark:border-white/10">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      Watchlists &amp; Engine Health
                    </h3>
                    <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                      {watchlists.length}
                      {quota.max_watchlists !== null ? ` / ${quota.max_watchlists}` : ''} watchlists
                      • Plan: {quota.display_name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsWatchlistSheetOpen(false)}
                    className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300"
                    aria-label="Close watchlist manager"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4">
                {/* Watchlists List */}
                <div className="space-y-2">
                  {watchlists.map((w) => {
                    const isSelected = w.id === selectedWatchlistId;
                    const isRenaming = renamingWatchlistId === w.id;
                    return (
                      <div
                        key={w.id}
                        className={`p-2.5 rounded-2xl border transition-colors ${
                          isSelected
                            ? 'bg-cyan-500/15 border-cyan-500/40'
                            : 'bg-slate-50 dark:bg-[#0b101d] border-slate-200 dark:border-white/10'
                        }`}
                      >
                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              onRenameWatchlist(w.id);
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              maxLength={64}
                              autoFocus
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#050811] border border-cyan-500 text-slate-900 dark:text-white outline-none"
                            />
                            <button
                              type="submit"
                              className="p-1.5 rounded-lg bg-cyan-500 text-slate-950"
                              aria-label="Save rename"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingWatchlistId(null)}
                              className="p-1.5 rounded-lg text-slate-400"
                              aria-label="Cancel rename"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWatchlistId(w.id);
                                setActiveTab('watchlist');
                                setIsWatchlistSheetOpen(false);
                              }}
                              className="flex-1 text-left min-w-0"
                            >
                              <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                {w.name}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                {w.items.length} symbol{w.items.length === 1 ? '' : 's'}
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingWatchlistId(w.id);
                                  setRenameValue(w.name);
                                }}
                                className="p-1.5 rounded-lg bg-white dark:bg-white/5 text-slate-500 dark:text-slate-300"
                                title="Rename Watchlist"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busyAction === `del_wl_${w.id}`}
                                onClick={() => onDeleteWatchlist(w)}
                                className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500"
                                title="Delete Watchlist"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Create New Watchlist Form */}
                {creatingWatchlist ? (
                  <form
                    onSubmit={(e) => {
                      onCreateWatchlist(e);
                    }}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0b101d] border border-cyan-500/35 space-y-2"
                  >
                    <label className="block text-[10px] font-mono font-black uppercase text-slate-500">
                      New Watchlist Name
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newWatchlistName}
                        onChange={(e) => setNewWatchlistName(e.target.value)}
                        placeholder="e.g., Core Perps, Breakout Radar"
                        maxLength={64}
                        autoFocus
                        className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#050811] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-cyan-500"
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={busyAction === 'create_wl' || !newWatchlistName.trim()}
                        className="py-2 px-3 text-xs rounded-xl"
                      >
                        Create
                      </Button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingWatchlist(false);
                          setNewWatchlistName('');
                        }}
                        className="p-1.5 text-slate-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCreatingWatchlist(true)}
                    className="w-full py-2.5 px-3 rounded-xl border border-dashed border-cyan-500/45 text-xs font-mono font-black text-cyan-600 dark:text-cyan-300 flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Create New Watchlist
                  </button>
                )}

                {/* Live Server Engine Telemetry */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 font-mono text-[10.5px] space-y-1.5">
                  <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    24/7 Server Engine Telemetry
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Binance Spot Feed</span>
                    <span className={engine.spot_connected ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                      {engine.spot_connected ? `Live (${engine.spot_symbols_cached} pairs)` : 'Offline'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">USD-M Futures Feed</span>
                    <span className={engine.futures_connected ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                      {engine.futures_connected ? `Live (${engine.futures_symbols_cached} pairs)` : 'Offline'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Rules Evaluated</span>
                    <span className="text-slate-900 dark:text-white font-bold">
                      {engine.active_alerts_evaluated}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default MobileSentinelsShell;
