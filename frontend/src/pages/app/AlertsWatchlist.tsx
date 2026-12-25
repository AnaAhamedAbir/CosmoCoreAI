import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellPlus,
  Check,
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
import { ChevronDownIcon } from '@/constants';
import { useToast } from '@/context/ToastContext';
import { useMarketStore } from '@/store/marketStore';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';
import {
  extractApiError,
  formatCompactVolume,
  formatLivePrice,
  sentinelService,
} from '@/services/sentinelService';
import type {
  ChannelCapabilities,
  LiveTicker,
  SentinelAlert,
  SentinelAlertCreatePayload,
  SentinelAlertEvent,
  SentinelAlertUpdatePayload,
  SentinelEngineHealth,
  SentinelMarket,
  SentinelQuota,
  SentinelWatchlist,
  SentinelWatchlistItem,
} from '@/types/sentinel';
import SymbolSearchModal from '@/components/features/sentinels/SymbolSearchModal';
import SentinelAlertModal from '@/components/features/sentinels/SentinelAlertModal';
import { MobileSentinelsShell } from '@/components/features/sentinels/MobileSentinelsShell';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

type AlertTab = 'all' | 'active' | 'paused' | 'triggered' | 'history';

const DEFAULT_CHANNELS: ChannelCapabilities = {
  in_app_enabled: true,
  telegram_connected: false,
  telegram_enabled: false,
  email_configured: false,
};

const DEFAULT_QUOTA: SentinelQuota = {
  plan_tier: 'free',
  display_name: 'Free',
  active_sentinels: 0,
  max_active_sentinels: 5,
  watchlists: 0,
  max_watchlists: 3,
  max_watchlist_symbols: 30,
  indicator_sentinels_enabled: false,
};

const DEFAULT_ENGINE: SentinelEngineHealth = {
  running: false,
  spot_connected: false,
  futures_connected: false,
  spot_symbols_cached: 0,
  futures_symbols_cached: 0,
  last_spot_tick_at: null,
  last_futures_tick_at: null,
  active_alerts_evaluated: 0,
};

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
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const RealSparkline: React.FC<{ closes: number[]; isPositive: boolean; idKey: string }> = ({
  closes,
  isPositive,
  idKey,
}) => {
  const safeId = `spark_${sanitizeSvgId(idKey)}`;
  const color = isPositive ? '#10B981' : '#F43F5E';
  const chartData = useMemo(() => closes.map((value) => ({ value })), [closes]);

  if (chartData.length < 2) return null;

  return (
    <div className="h-14 w-full absolute bottom-0 left-0 right-0 opacity-25 pointer-events-none">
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

const AlertsWatchlist: React.FC = () => {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { setGlobalSymbol } = useMarketStore();
  const { isPhoneMobileUI } = useDeviceProfile();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [watchlists, setWatchlists] = useState<SentinelWatchlist[]>([]);
  const [selectedWatchlistId, setSelectedWatchlistId] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<SentinelAlert[]>([]);
  const [events, setEvents] = useState<SentinelAlertEvent[]>([]);
  const [channels, setChannels] = useState<ChannelCapabilities>(DEFAULT_CHANNELS);
  const [quota, setQuota] = useState<SentinelQuota>(DEFAULT_QUOTA);
  const [engine, setEngine] = useState<SentinelEngineHealth>(DEFAULT_ENGINE);

  // Live ticker map keyed by `${market}:${symbol}`
  const [liveTickers, setLiveTickers] = useState<Record<string, LiveTicker>>({});
  // Tick direction flash keyed by `${market}:${symbol}`
  const [tickFlash, setTickFlash] = useState<Record<string, 'up' | 'down'>>({});
  const prevPricesRef = useRef<Record<string, number>>({});
  // Real Binance 24h (1h candle) sparklines keyed by `${market}:${symbol}`
  const [sparklines, setSparklines] = useState<Record<string, number[]>>({});

  // UI states
  const [activeTab, setActiveTab] = useState<AlertTab>('all');
  const [isWatchlistDropdownOpen, setIsWatchlistDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Inline watchlist create / rename state
  const [creatingWatchlist, setCreatingWatchlist] = useState(false);
  const [newWatchlistName, setNewWatchlistName] = useState('');
  const [renamingWatchlistId, setRenamingWatchlistId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Modals
  const [isSymbolModalOpen, setIsSymbolModalOpen] = useState(false);
  const [alertModalState, setAlertModalState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    editingAlert?: SentinelAlert | null;
    initialSymbol?: string;
    initialMarket?: SentinelMarket;
  }>({ open: false, mode: 'create' });

  // ── Hydrate Overview from Backend ───────────────────────────────────────────

  const hydrateOverview = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const data = await sentinelService.getOverview(60);
      setWatchlists(data.watchlists);
      setAlerts(data.alerts);
      setEvents(data.events);
      setChannels(data.channels);
      setQuota(data.quota);
      setEngine(data.engine);

      // Seed live ticker map from overview response (strictly real Binance snapshots)
      const initialTickers: Record<string, LiveTicker> = {};
      for (const wl of data.watchlists) {
        for (const item of wl.items) {
          if (item.ticker) {
            const k = `${item.market}:${item.symbol}`;
            initialTickers[k] = item.ticker;
            prevPricesRef.current[k] = item.ticker.price;
          }
        }
      }
      if (Object.keys(initialTickers).length > 0) {
        setLiveTickers((prev) => ({ ...prev, ...initialTickers }));
      }

      setSelectedWatchlistId((prevId) => {
        if (prevId !== null && data.watchlists.some((w) => w.id === prevId)) {
          return prevId;
        }
        return data.watchlists[0]?.id ?? null;
      });
      setLoadError(null);
    } catch (err) {
      const msg = extractApiError(err, 'Unable to load Sentinels from server.');
      setLoadError(msg);
      if (!silent) showToast(msg, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void hydrateOverview(false);
  }, [hydrateOverview]);

  // ── Live WebSocket Stream (/ws/sentinels) ───────────────────────────────────

  useEffect(() => {
    const disconnect = sentinelService.connectStream(
      (msg) => {
        if (msg.type === 'sentinel_snapshot' || msg.type === 'sentinel_tickers') {
          if (msg.engine) setEngine(msg.engine);
          if (msg.tickers && Object.keys(msg.tickers).length > 0) {
            const flashes: Record<string, 'up' | 'down'> = {};
            for (const [k, snap] of Object.entries(msg.tickers)) {
              const prevPx = prevPricesRef.current[k];
              if (prevPx !== undefined && snap.price !== prevPx) {
                flashes[k] = snap.price > prevPx ? 'up' : 'down';
              }
              prevPricesRef.current[k] = snap.price;
            }
            setLiveTickers((prev) => ({ ...prev, ...msg.tickers }));
            if (Object.keys(flashes).length > 0) {
              setTickFlash((prev) => ({ ...prev, ...flashes }));
            }
          }
        } else if (msg.type === 'sentinel_triggered') {
          if (msg.alert) {
            const updatedAlert = msg.alert;
            setAlerts((prev) => {
              const exists = prev.some((a) => a.id === updatedAlert.id);
              return exists
                ? prev.map((a) => (a.id === updatedAlert.id ? updatedAlert : a))
                : [updatedAlert, ...prev];
            });
            setQuota((prev) => ({
              ...prev,
              active_sentinels:
                updatedAlert.status === 'triggered'
                  ? Math.max(0, prev.active_sentinels - 1)
                  : prev.active_sentinels,
            }));
          }
          if (msg.event) {
            const newEvent = msg.event;
            setEvents((prev) => [newEvent, ...prev.filter((e) => e.id !== newEvent.id)].slice(0, 80));
            showToast(`${newEvent.title}`, 'warning');
          }
        }
      },
      (connected) => setWsConnected(connected)
    );
    return disconnect;
  }, [showToast]);

  // Clear tick flash highlight smoothly
  useEffect(() => {
    if (Object.keys(tickFlash).length === 0) return;
    const t = setTimeout(() => setTickFlash({}), 650);
    return () => clearTimeout(t);
  }, [tickFlash]);

  // Close watchlist dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsWatchlistDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const selectedWatchlist = useMemo(
    () => watchlists.find((w) => w.id === selectedWatchlistId) || null,
    [watchlists, selectedWatchlistId]
  );

  // Fetch real Binance 1h sparklines whenever selected watchlist items change
  const watchlistSymbolSignature = useMemo(() => {
    if (!selectedWatchlist) return '';
    return selectedWatchlist.items.map((i) => `${i.market}:${i.symbol}`).sort().join(',');
  }, [selectedWatchlist]);

  useEffect(() => {
    if (!selectedWatchlist || selectedWatchlist.items.length === 0) return;
    let active = true;

    const byMarket: Record<SentinelMarket, string[]> = { spot: [], futures: [] };
    for (const item of selectedWatchlist.items) {
      byMarket[item.market].push(item.symbol);
    }

    const fetchAll = async () => {
      const updates: Record<string, number[]> = {};
      await Promise.all(
        (['spot', 'futures'] as SentinelMarket[]).map(async (m) => {
          const syms = byMarket[m];
          if (syms.length === 0) return;
          try {
            const map = await sentinelService.getSparklines(m, syms, '1h', 24);
            for (const [sym, closes] of Object.entries(map)) {
              updates[`${m}:${sym}`] = closes;
            }
          } catch {
            // Leave sparkline absent rather than fabricating points
          }
        })
      );
      if (active && Object.keys(updates).length > 0) {
        setSparklines((prev) => ({ ...prev, ...updates }));
      }
    };

    void fetchAll();
    const refreshTimer = setInterval(() => void fetchAll(), 5 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(refreshTimer);
    };
  }, [selectedWatchlist?.id, watchlistSymbolSignature]);

  // ── Watchlist Actions ───────────────────────────────────────────────────────

  const handleCreateWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newWatchlistName.trim();
    if (!name) return;
    setBusyAction('create_wl');
    try {
      const created = await sentinelService.createWatchlist(name);
      setWatchlists((prev) => [...prev, created]);
      setSelectedWatchlistId(created.id);
      setQuota((prev) => ({ ...prev, watchlists: prev.watchlists + 1 }));
      setNewWatchlistName('');
      setCreatingWatchlist(false);
      showToast(`Watchlist "${created.name}" created.`, 'success');
    } catch (err) {
      showToast(extractApiError(err, 'Could not create watchlist.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRenameWatchlist = async (wlId: number) => {
    const name = renameValue.trim();
    if (!name) {
      setRenamingWatchlistId(null);
      return;
    }
    setBusyAction(`rename_wl_${wlId}`);
    try {
      const updated = await sentinelService.renameWatchlist(wlId, name);
      setWatchlists((prev) => prev.map((w) => (w.id === wlId ? updated : w)));
      setRenamingWatchlistId(null);
      showToast('Watchlist renamed.', 'success');
    } catch (err) {
      showToast(extractApiError(err, 'Could not rename watchlist.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteWatchlist = async (wl: SentinelWatchlist) => {
    if (!window.confirm(`Delete watchlist "${wl.name}" and its ${wl.items.length} symbol(s)?`)) {
      return;
    }
    setBusyAction(`del_wl_${wl.id}`);
    try {
      await sentinelService.deleteWatchlist(wl.id);
      setWatchlists((prev) => {
        const next = prev.filter((w) => w.id !== wl.id);
        setSelectedWatchlistId((cur) => (cur === wl.id ? next[0]?.id ?? null : cur));
        return next;
      });
      setQuota((prev) => ({ ...prev, watchlists: Math.max(0, prev.watchlists - 1) }));
      showToast(`Deleted "${wl.name}".`, 'info');
    } catch (err) {
      showToast(extractApiError(err, 'Could not delete watchlist.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddWatchlistSymbol = async (symbol: string, market: SentinelMarket) => {
    if (!selectedWatchlist) return;
    try {
      const item = await sentinelService.addWatchlistItem(selectedWatchlist.id, symbol, market);
      setWatchlists((prev) =>
        prev.map((w) =>
          w.id === selectedWatchlist.id ? { ...w, items: [...w.items, item] } : w
        )
      );
      if (item.ticker) {
        const k = `${item.market}:${item.symbol}`;
        setLiveTickers((prev) => ({ ...prev, [k]: item.ticker! }));
        prevPricesRef.current[k] = item.ticker.price;
      }
      showToast(`Added ${item.display_symbol} (${market.toUpperCase()})`, 'success');
    } catch (err) {
      showToast(extractApiError(err, 'Failed to add symbol.'), 'error');
      throw err;
    }
  };

  const handleRemoveWatchlistItem = async (wlId: number, item: SentinelWatchlistItem) => {
    setBusyAction(`rm_item_${item.id}`);
    try {
      await sentinelService.removeWatchlistItem(wlId, item.id);
      setWatchlists((prev) =>
        prev.map((w) =>
          w.id === wlId ? { ...w, items: w.items.filter((i) => i.id !== item.id) } : w
        )
      );
      showToast(`Removed ${item.display_symbol}`, 'info');
    } catch (err) {
      showToast(extractApiError(err, 'Failed to remove symbol.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  // ── Alert Actions ───────────────────────────────────────────────────────────

  const handleCreateAlert = async (payload: SentinelAlertCreatePayload) => {
    const created = await sentinelService.createAlert(payload);
    setAlerts((prev) => [created, ...prev]);
    setQuota((prev) => ({ ...prev, active_sentinels: prev.active_sentinels + 1 }));
    showToast(`Sentinel armed for ${created.display_symbol}`, 'success');
  };

  const handleUpdateAlert = async (alertId: number, payload: SentinelAlertUpdatePayload) => {
    const prevAlert = alerts.find((a) => a.id === alertId);
    const updated = await sentinelService.updateAlert(alertId, payload);
    setAlerts((prev) => prev.map((a) => (a.id === alertId ? updated : a)));

    if (prevAlert && prevAlert.status !== updated.status) {
      setQuota((prev) => ({
        ...prev,
        active_sentinels:
          updated.status === 'active'
            ? prev.active_sentinels + 1
            : prevAlert.status === 'active'
            ? Math.max(0, prev.active_sentinels - 1)
            : prev.active_sentinels,
      }));
    }
    showToast('Sentinel updated.', 'success');
  };

  const handleTogglePause = async (alert: SentinelAlert) => {
    setBusyAction(`toggle_${alert.id}`);
    try {
      const nextStatus = alert.status === 'active' ? 'paused' : 'active';
      await handleUpdateAlert(alert.id, { status: nextStatus });
    } catch (err) {
      showToast(extractApiError(err, 'Failed to change sentinel status.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRearmAlert = async (alert: SentinelAlert) => {
    setBusyAction(`rearm_${alert.id}`);
    try {
      await handleUpdateAlert(alert.id, { status: 'active', rearm: true });
    } catch (err) {
      showToast(extractApiError(err, 'Failed to re-arm sentinel.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAlert = async (alert: SentinelAlert) => {
    setBusyAction(`del_alert_${alert.id}`);
    try {
      await sentinelService.deleteAlert(alert.id);
      setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
      if (alert.status === 'active') {
        setQuota((prev) => ({
          ...prev,
          active_sentinels: Math.max(0, prev.active_sentinels - 1),
        }));
      }
      showToast(`Deleted sentinel for ${alert.display_symbol}`, 'info');
    } catch (err) {
      showToast(extractApiError(err, 'Failed to delete sentinel.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearHistory = async () => {
    if (!window.confirm('Clear all sentinel trigger history logs?')) return;
    setBusyAction('clear_history');
    try {
      await sentinelService.clearEvents();
      setEvents([]);
      showToast('Trigger history cleared.', 'info');
    } catch (err) {
      showToast(extractApiError(err, 'Failed to clear history.'), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const openChartForSymbol = (displaySymbol: string) => {
    setGlobalSymbol(displaySymbol);
    navigate(getPathFromView(AppView.MARKET));
  };

  const openTelegramSettings = () => {
    navigate(`${getPathFromView(AppView.SETTINGS)}/notifications`);
  };

  // ── Derived Counts & Filters ────────────────────────────────────────────────

  const alertCounts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let triggered = 0;
    for (const a of alerts) {
      if (a.status === 'active') active++;
      else if (a.status === 'paused') paused++;
      else if (a.status === 'triggered' || a.status === 'expired') triggered++;
    }
    return { all: alerts.length, active, paused, triggered, history: events.length };
  }, [alerts, events.length]);

  const filteredAlerts = useMemo(() => {
    if (activeTab === 'all') return alerts;
    if (activeTab === 'active') return alerts.filter((a) => a.status === 'active');
    if (activeTab === 'paused') return alerts.filter((a) => a.status === 'paused');
    if (activeTab === 'triggered') {
      return alerts.filter((a) => a.status === 'triggered' || a.status === 'expired');
    }
    return [];
  }, [alerts, activeTab]);

  const selectedWatchlistKeys = useMemo(() => {
    const s = new Set<string>();
    if (selectedWatchlist) {
      for (const item of selectedWatchlist.items) {
        s.add(`${item.market}:${item.symbol}`);
      }
    }
    return s;
  }, [selectedWatchlist]);

  const feedIsLive = wsConnected && (engine.spot_connected || engine.futures_connected);

  // ── Shared Modals ───────────────────────────────────────────────────────────
  const sharedModals = (
    <>
      {isSymbolModalOpen && selectedWatchlist && (
        <SymbolSearchModal
          watchlistName={selectedWatchlist.name}
          existingKeys={selectedWatchlistKeys}
          onAdd={handleAddWatchlistSymbol}
          onClose={() => setIsSymbolModalOpen(false)}
        />
      )}

      {alertModalState.open && (
        <SentinelAlertModal
          mode={alertModalState.mode}
          editingAlert={alertModalState.editingAlert}
          initialSymbol={alertModalState.initialSymbol}
          initialMarket={alertModalState.initialMarket}
          liveTickers={liveTickers}
          channels={channels}
          quota={quota}
          onCreate={handleCreateAlert}
          onUpdate={handleUpdateAlert}
          onOpenTelegramSettings={() => {
            setAlertModalState({ open: false, mode: 'create' });
            openTelegramSettings();
          }}
          onClose={() => setAlertModalState({ open: false, mode: 'create' })}
        />
      )}
    </>
  );

  // ── Dedicated 9:16 Portrait Smartphone UI ───────────────────────────────────
  if (isPhoneMobileUI) {
    return (
      <>
        {sharedModals}
        <MobileSentinelsShell
          loading={loading}
          loadError={loadError}
          wsConnected={wsConnected}
          feedIsLive={feedIsLive}
          watchlists={watchlists}
          selectedWatchlist={selectedWatchlist}
          selectedWatchlistId={selectedWatchlistId}
          setSelectedWatchlistId={setSelectedWatchlistId}
          alerts={alerts}
          events={events}
          channels={channels}
          quota={quota}
          engine={engine}
          liveTickers={liveTickers}
          tickFlash={tickFlash}
          sparklines={sparklines}
          alertCounts={alertCounts}
          busyAction={busyAction}
          creatingWatchlist={creatingWatchlist}
          setCreatingWatchlist={setCreatingWatchlist}
          newWatchlistName={newWatchlistName}
          setNewWatchlistName={setNewWatchlistName}
          renamingWatchlistId={renamingWatchlistId}
          setRenamingWatchlistId={setRenamingWatchlistId}
          renameValue={renameValue}
          setRenameValue={setRenameValue}
          onRefresh={() => void hydrateOverview(false)}
          onCreateWatchlist={(e) => void handleCreateWatchlist(e)}
          onRenameWatchlist={(id) => void handleRenameWatchlist(id)}
          onDeleteWatchlist={(wl) => void handleDeleteWatchlist(wl)}
          onRemoveWatchlistItem={(wlId, item) => void handleRemoveWatchlistItem(wlId, item)}
          onOpenSymbolModal={() => setIsSymbolModalOpen(true)}
          onOpenCreateAlert={(initialSymbol, initialMarket) =>
            setAlertModalState({
              open: true,
              mode: 'create',
              initialSymbol,
              initialMarket,
            })
          }
          onOpenEditAlert={(editingAlert) =>
            setAlertModalState({
              open: true,
              mode: 'edit',
              editingAlert,
            })
          }
          onTogglePause={(alert) => void handleTogglePause(alert)}
          onRearmAlert={(alert) => void handleRearmAlert(alert)}
          onDeleteAlert={(alert) => void handleDeleteAlert(alert)}
          onClearHistory={() => void handleClearHistory()}
          onOpenChart={openChartForSymbol}
          onOpenTelegramSettings={openTelegramSettings}
        />
      </>
    );
  }

  // ── Render (Desktop & Tablet Untouched) ─────────────────────────────────────

  return (
    <div className="h-full flex flex-col gap-5">
      {sharedModals}

      {/* Header & Live Engine Telemetry Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Shield className="w-6 h-6 text-brand-primary" />
              Market Sentinels
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                feedIsLive
                  ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                  : wsConnected
                  ? 'bg-amber-500/10 text-amber-500 border-amber-500/25'
                  : 'bg-rose-500/10 text-rose-500 border-rose-500/25'
              }`}
              title={`Spot WS: ${engine.spot_connected ? 'Live' : 'Offline'} (${engine.spot_symbols_cached} pairs) | Futures WS: ${engine.futures_connected ? 'Live' : 'Offline'} (${engine.futures_symbols_cached} pairs)`}
            >
              {feedIsLive ? (
                <>
                  <Wifi className="w-3.5 h-3.5" /> 24/7 Live Engine
                </>
              ) : wsConnected ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Syncing Binance Feed
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" /> Reconnecting Stream
                </>
              )}
            </span>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Real-time Binance Spot &amp; USD-M Futures watchlists with 24/7 server-evaluated alerts.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          {/* Quota Pill */}
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1E1E1E] text-xs flex items-center gap-2">
            <span className="text-gray-500 dark:text-gray-400 font-medium">Armed:</span>
            <span className="font-mono font-bold text-slate-900 dark:text-white">
              {alertCounts.active}
              {quota.max_active_sentinels !== null ? ` / ${quota.max_active_sentinels}` : ' / ∞'}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary text-[10px] font-bold uppercase">
              {quota.plan_tier}
            </span>
          </div>

          {/* Telegram Delivery Shortcut */}
          <button
            type="button"
            onClick={openTelegramSettings}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
              channels.telegram_enabled
                ? 'bg-sky-500/10 border-sky-500/25 text-sky-500 hover:bg-sky-500/15'
                : 'bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            {channels.telegram_enabled ? 'Telegram Active' : 'Connect Telegram'}
          </button>

          <button
            type="button"
            onClick={() => void hydrateOverview(false)}
            disabled={loading}
            className="p-2 rounded-xl bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1E1E1E] text-gray-500 hover:text-slate-900 dark:hover:text-white transition-colors"
            title="Refresh live data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <Button
            variant="primary"
            onClick={() => setAlertModalState({ open: true, mode: 'create' })}
            className="rounded-xl shadow-lg shadow-brand-primary/20 flex items-center gap-2 py-2 px-4 text-sm"
          >
            <Plus className="w-4 h-4" />
            New Sentinel
          </Button>
        </div>
      </div>

      {/* Honest Error State Banner (Zero Fake Fallback) */}
      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-rose-500 text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button variant="secondary" onClick={() => void hydrateOverview(false)} className="text-xs py-1.5 px-3 rounded-lg">
            Retry
          </Button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && watchlists.length === 0 && alerts.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-sm font-medium">Connecting to Sentinels database &amp; live Binance stream...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 flex-1">
          {/* ── LEFT COLUMN: LIVE WATCHLISTS ── */}
          <div className="lg:col-span-4 flex flex-col gap-4 min-h-0">
            <div className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-2xl p-4 shadow-sm flex flex-col gap-3">
              {/* Watchlist Selector & Controls */}
              {watchlists.length > 0 && selectedWatchlist ? (
                <div className="flex items-center gap-2">
                  <div ref={dropdownRef} className="relative flex-1 min-w-0">
                    {renamingWatchlistId === selectedWatchlist.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleRenameWatchlist(selectedWatchlist.id);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          maxLength={64}
                          autoFocus
                          className="flex-1 px-3 py-1.5 text-sm rounded-lg bg-gray-50 dark:bg-[#141414] border border-brand-primary text-slate-900 dark:text-white outline-none"
                        />
                        <button
                          type="submit"
                          className="p-1.5 rounded-lg bg-brand-primary text-white"
                          title="Save name"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingWatchlistId(null)}
                          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-white/5"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsWatchlistDropdownOpen((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-[#222] hover:border-brand-primary/50 transition-colors"
                      >
                        <div className="text-left min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            Watchlist ({selectedWatchlist.items.length})
                          </p>
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {selectedWatchlist.name}
                          </p>
                        </div>
                        <ChevronDownIcon
                          className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${
                            isWatchlistDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    )}

                    {isWatchlistDropdownOpen && (
                      <div className="absolute top-full left-0 right-0 mt-1.5 z-30 bg-white dark:bg-[#0D0D0D] border border-gray-200 dark:border-[#242424] rounded-xl shadow-xl overflow-hidden">
                        {watchlists.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => {
                              setSelectedWatchlistId(w.id);
                              setIsWatchlistDropdownOpen(false);
                            }}
                            className="w-full px-4 py-2.5 text-left text-sm flex items-center justify-between hover:bg-gray-50 dark:hover:bg-white/5 transition-colors"
                          >
                            <span
                              className={
                                w.id === selectedWatchlist.id
                                  ? 'font-bold text-brand-primary'
                                  : 'text-slate-700 dark:text-gray-300'
                              }
                            >
                              {w.name}
                            </span>
                            <span className="text-xs font-mono text-gray-400">
                              {w.items.length}
                            </span>
                          </button>
                        ))}
                        <div className="border-t border-gray-100 dark:border-[#1E1E1E] p-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setIsWatchlistDropdownOpen(false);
                              setCreatingWatchlist(true);
                            }}
                            className="w-full px-3 py-2 rounded-lg text-xs font-bold text-brand-primary hover:bg-brand-primary/10 flex items-center gap-1.5 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> Create New Watchlist
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setRenamingWatchlistId(selectedWatchlist.id);
                      setRenameValue(selectedWatchlist.name);
                    }}
                    className="p-2 rounded-xl border border-gray-200 dark:border-[#222] text-gray-400 hover:text-slate-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-white/5"
                    title="Rename Watchlist"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteWatchlist(selectedWatchlist)}
                    disabled={busyAction === `del_wl_${selectedWatchlist.id}`}
                    className="p-2 rounded-xl border border-gray-200 dark:border-[#222] text-gray-400 hover:text-rose-500 hover:bg-rose-500/10"
                    title="Delete Watchlist"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    Watchlists
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreatingWatchlist(true)}
                    className="text-xs font-bold text-brand-primary hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Watchlist
                  </button>
                </div>
              )}

              {/* Inline New Watchlist Form */}
              {creatingWatchlist && (
                <form onSubmit={handleCreateWatchlist} className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newWatchlistName}
                    onChange={(e) => setNewWatchlistName(e.target.value)}
                    placeholder="e.g., Core Perps, Breakout Radar"
                    maxLength={64}
                    autoFocus
                    className="flex-1 px-3 py-2 text-xs rounded-xl bg-gray-50 dark:bg-[#141414] border border-gray-200 dark:border-[#252525] text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-primary outline-none"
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
                    className="p-2 text-gray-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              )}

              {selectedWatchlist && (
                <button
                  type="button"
                  onClick={() => setIsSymbolModalOpen(true)}
                  className="w-full py-2 px-3 rounded-xl border border-dashed border-gray-300 dark:border-[#2A2A2A] text-xs font-bold text-gray-500 dark:text-gray-300 hover:text-brand-primary hover:border-brand-primary/50 hover:bg-brand-primary/5 transition-all flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Live Binance Symbol
                </button>
              )}
            </div>

            {/* Watchlist Symbols List or Clean Empty State */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-3">
              {!selectedWatchlist ? (
                <div className="bg-white dark:bg-[#0A0A0A] border border-dashed border-gray-200 dark:border-[#222] rounded-2xl p-8 text-center flex flex-col items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
                    <Activity className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      No Watchlists Yet
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-xs">
                      Create your first watchlist to stream real-time Binance Spot &amp; Futures prices, 24h volume, and live sparklines.
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => setCreatingWatchlist(true)}
                    className="rounded-xl text-xs py-2 px-4 flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Create Watchlist
                  </Button>
                </div>
              ) : selectedWatchlist.items.length === 0 ? (
                <div className="bg-white dark:bg-[#0A0A0A] border border-dashed border-gray-200 dark:border-[#222] rounded-2xl p-8 text-center flex flex-col items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-gray-100 dark:bg-white/5 text-gray-400 flex items-center justify-center">
                    <LineChart className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      &ldquo;{selectedWatchlist.name}&rdquo; is Empty
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Search and add any live Binance Spot or USD-M Perpetual pair.
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => setIsSymbolModalOpen(true)}
                    className="rounded-xl text-xs py-2 px-4 flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Add Live Symbol
                  </Button>
                </div>
              ) : (
                selectedWatchlist.items.map((item) => {
                  const key = `${item.market}:${item.symbol}`;
                  const ticker = liveTickers[key] || item.ticker;
                  const flash = tickFlash[key];
                  const spark = sparklines[key];
                  const changePct = ticker?.change_percent_24h ?? null;
                  const isPos = (changePct ?? 0) >= 0;

                  return (
                    <div
                      key={item.id}
                      className="relative overflow-hidden bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-2xl p-4 shadow-sm hover:border-brand-primary/40 transition-all group"
                    >
                      {spark && spark.length >= 2 && (
                        <RealSparkline closes={spark} isPositive={isPos} idKey={key} />
                      )}

                      <div className="relative z-10 flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <CoinLogo symbol={item.display_symbol} className="w-9 h-9 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openChartForSymbol(item.display_symbol)}
                                className="font-bold text-base text-slate-900 dark:text-white hover:text-brand-primary transition-colors truncate"
                                title="Open in Live Market chart"
                              >
                                {item.display_symbol}
                              </button>
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 dark:bg-white/10 text-gray-500 dark:text-gray-400">
                                {item.market === 'futures' ? 'PERP' : 'SPOT'}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono text-gray-500 mt-0.5">
                              24h Vol: {formatCompactVolume(ticker?.quote_volume_24h)}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p
                            className={`font-mono text-base font-bold transition-colors duration-300 ${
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
                              className={`text-xs font-mono font-bold ${
                                isPos ? 'text-emerald-500' : 'text-rose-500'
                              }`}
                            >
                              {isPos ? '+' : ''}
                              {changePct.toFixed(2)}%
                            </p>
                          ) : (
                            <p className="text-[11px] text-gray-400">—</p>
                          )}
                        </div>
                      </div>

                      {/* Footer Quick Actions */}
                      <div className="relative z-10 mt-3 pt-2.5 border-t border-gray-100 dark:border-white/5 flex items-center justify-between text-[11px]">
                        <span className="font-mono text-gray-400">
                          {ticker
                            ? `H ${formatLivePrice(ticker.high_24h)} · L ${formatLivePrice(ticker.low_24h)}`
                            : 'Awaiting live tick'}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openChartForSymbol(item.display_symbol)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-brand-primary hover:bg-brand-primary/10 transition-colors"
                            title="Open Live Chart"
                          >
                            <LineChart className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAlertModalState({
                                open: true,
                                mode: 'create',
                                initialSymbol: item.symbol,
                                initialMarket: item.market,
                              })
                            }
                            className="p-1.5 rounded-lg text-gray-400 hover:text-amber-500 hover:bg-amber-500/10 transition-colors"
                            title={`Arm Sentinel on ${item.display_symbol}`}
                          >
                            <BellPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyAction === `rm_item_${item.id}`}
                            onClick={() => void handleRemoveWatchlistItem(selectedWatchlist.id, item)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                            title="Remove from Watchlist"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* ── RIGHT COLUMN: 24/7 SERVER-SIDE SENTINELS & HISTORY ── */}
          <div className="lg:col-span-8 flex flex-col min-h-0">
            <div className="bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-[#1A1A1A] rounded-2xl p-5 flex-1 flex flex-col shadow-sm min-h-0">
              {/* Tabs Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-gray-100 dark:border-[#1A1A1A]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: 'All', count: alertCounts.all },
                      { id: 'active', label: 'Armed', count: alertCounts.active },
                      { id: 'paused', label: 'Paused', count: alertCounts.paused },
                      { id: 'triggered', label: 'Triggered', count: alertCounts.triggered },
                      { id: 'history', label: 'History', count: alertCounts.history },
                    ] as Array<{ id: AlertTab; label: string; count: number }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                        activeTab === tab.id
                          ? 'bg-brand-primary text-white shadow-sm'
                          : 'bg-gray-100 dark:bg-[#141414] text-gray-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.id === 'history' && <History className="w-3.5 h-3.5" />}
                      {tab.label}
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                          activeTab === tab.id
                            ? 'bg-white/20 text-white'
                            : 'bg-white dark:bg-[#0A0A0A] text-gray-500'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </div>

                {activeTab === 'history' && events.length > 0 && (
                  <button
                    type="button"
                    disabled={busyAction === 'clear_history'}
                    onClick={() => void handleClearHistory()}
                    className="text-xs font-semibold text-gray-400 hover:text-rose-500 flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear History
                  </button>
                )}
              </div>

              {/* Content Area */}
              {activeTab === 'history' ? (
                <div className="flex-1 overflow-y-auto pr-1 space-y-2.5">
                  {events.length === 0 ? (
                    <div className="py-16 text-center flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-white/5 text-gray-400 flex items-center justify-center">
                        <History className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          No Trigger Events Recorded Yet
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-sm">
                          Every time a server-side Sentinel fires, its exact price, indicator reading, and delivered channels are permanently logged here.
                        </p>
                      </div>
                    </div>
                  ) : (
                    events.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-4 rounded-xl bg-gray-50 dark:bg-[#0E0E0E] border border-gray-200 dark:border-[#1E1E1E] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <CoinLogo symbol={ev.display_symbol} className="w-8 h-8 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">
                                {ev.title}
                              </span>
                              <span className="text-[11px] font-mono text-gray-400 flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {formatRelativeTime(ev.created_at)}
                              </span>
                            </div>
                            <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                              {ev.message}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {ev.price !== null && (
                            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#242424] text-slate-900 dark:text-white">
                              {formatLivePrice(ev.price)}
                            </span>
                          )}
                          <div className="flex items-center gap-1">
                            {ev.channels_delivered.map((ch) => (
                              <span
                                key={ch}
                                className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                              >
                                {ch === 'in_app' ? 'In-App' : ch}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : filteredAlerts.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-14 text-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
                    <Bell className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {alerts.length === 0
                        ? 'No Sentinels Armed Yet'
                        : `No ${activeTab} sentinels`}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-md">
                      {alerts.length === 0
                        ? 'Arm a real-time price, 24h momentum, RSI, SMA Cross, or Volume Spike Sentinel. The backend engine monitors live Binance markets 24/7 and routes alerts to In-App & Telegram.'
                        : 'Switch tabs or arm a new Sentinel rule to monitor another market condition.'}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => setAlertModalState({ open: true, mode: 'create' })}
                    className="rounded-xl text-sm py-2.5 px-5 flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" /> Arm New Sentinel
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto pr-1 content-start flex-1">
                  {filteredAlerts.map((alert) => {
                    const key = `${alert.market}:${alert.symbol}`;
                    const liveSnap = liveTickers[key];
                    const livePrice = liveSnap?.price ?? alert.live_price;
                    const isActive = alert.status === 'active';
                    const isPaused = alert.status === 'paused';
                    const isTriggered = alert.status === 'triggered';

                    // Live distance to target for price rules
                    let distanceLabel: string | null = null;
                    if (
                      livePrice &&
                      livePrice > 0 &&
                      (alert.trigger_type === 'price_above' || alert.trigger_type === 'price_below')
                    ) {
                      const target = Number(alert.params?.threshold);
                      if (Number.isFinite(target) && target > 0) {
                        const pctDiff = ((target - livePrice) / livePrice) * 100;
                        distanceLabel = `${pctDiff >= 0 ? '+' : ''}${pctDiff.toFixed(2)}% away`;
                      }
                    }

                    return (
                      <div
                        key={alert.id}
                        className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                          isTriggered
                            ? 'bg-amber-500/[0.04] border-amber-500/30'
                            : isPaused
                            ? 'bg-gray-50/70 dark:bg-[#0D0D0D]/60 border-gray-200 dark:border-[#1B1B1B] opacity-80'
                            : 'bg-gray-50 dark:bg-[#0E0E0E] border-gray-200 dark:border-[#1E1E1E] hover:border-brand-primary/40'
                        }`}
                      >
                        <div>
                          {/* Top Row */}
                          <div className="flex items-start justify-between gap-2 mb-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CoinLogo symbol={alert.display_symbol} className="w-8 h-8 shrink-0" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => openChartForSymbol(alert.display_symbol)}
                                    className="font-bold text-sm text-slate-900 dark:text-white hover:text-brand-primary transition-colors"
                                  >
                                    {alert.display_symbol}
                                  </button>
                                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-white dark:bg-[#171717] border border-gray-200 dark:border-[#262626] text-gray-500">
                                    {alert.market === 'futures' ? 'PERP' : 'SPOT'}
                                  </span>
                                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary">
                                    {alert.frequency === 'rearm'
                                      ? `Recurring · ${alert.cooldown_minutes}m`
                                      : 'Once'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono text-gray-400">
                                  <span>Live: {formatLivePrice(livePrice)}</span>
                                  {distanceLabel && isActive && (
                                    <span className="text-brand-primary font-semibold">
                                      ({distanceLabel})
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Status Pill */}
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                                isActive
                                  ? 'bg-emerald-500/15 text-emerald-500'
                                  : isTriggered
                                  ? 'bg-amber-500/15 text-amber-500'
                                  : isPaused
                                  ? 'bg-gray-200 dark:bg-white/10 text-gray-500'
                                  : 'bg-rose-500/15 text-rose-500'
                              }`}
                            >
                              {isActive && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              )}
                              {alert.status}
                            </span>
                          </div>

                          {/* Rule Condition */}
                          <p className="font-mono text-sm font-semibold text-slate-800 dark:text-gray-200 bg-white dark:bg-[#080808] border border-gray-200 dark:border-[#1D1D1D] rounded-xl px-3 py-2">
                            {alert.condition_label}
                          </p>

                          {alert.note && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 italic line-clamp-2">
                              &ldquo;{alert.note}&rdquo;
                            </p>
                          )}

                          {alert.last_triggered_at && (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-2 font-mono">
                              Last hit {formatRelativeTime(alert.last_triggered_at)}
                              {alert.last_triggered_price !== null
                                ? ` @ ${formatLivePrice(alert.last_triggered_price)}`
                                : ''}
                              {alert.trigger_count > 1 ? ` (${alert.trigger_count}x)` : ''}
                            </p>
                          )}

                          {alert.last_error && (
                            <p className="text-[11px] text-rose-500 mt-1.5">
                              {alert.last_error}
                            </p>
                          )}
                        </div>

                        {/* Bottom Channels & Action Controls */}
                        <div className="pt-3 border-t border-gray-200/80 dark:border-white/5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {alert.channels.map((ch) => (
                              <span
                                key={ch}
                                className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white dark:bg-[#141414] border border-gray-200 dark:border-[#242424] text-gray-600 dark:text-gray-300"
                              >
                                {ch === 'in_app' && <Bell className="w-2.5 h-2.5 text-brand-primary" />}
                                {ch === 'telegram' && <Send className="w-2.5 h-2.5 text-sky-500" />}
                                {ch === 'email' && <Mail className="w-2.5 h-2.5 text-emerald-500" />}
                                {ch === 'in_app' ? 'In-App' : ch === 'telegram' ? 'Telegram' : 'Email'}
                              </span>
                            ))}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {(isTriggered || alert.status === 'expired') ? (
                              <button
                                type="button"
                                disabled={busyAction === `rearm_${alert.id}`}
                                onClick={() => void handleRearmAlert(alert)}
                                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-brand-primary/10 text-brand-primary hover:bg-brand-primary/20 flex items-center gap-1 transition-colors"
                                title="Re-arm sentinel"
                              >
                                <RotateCcw className="w-3 h-3" /> Re-arm
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyAction === `toggle_${alert.id}`}
                                onClick={() => void handleTogglePause(alert)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-slate-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-white/10 transition-colors"
                                title={isActive ? 'Pause sentinel' : 'Resume sentinel'}
                              >
                                {isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setAlertModalState({
                                  open: true,
                                  mode: 'edit',
                                  editingAlert: alert,
                                })
                              }
                              className="p-1.5 rounded-lg text-gray-400 hover:text-brand-primary hover:bg-brand-primary/10 transition-colors"
                              title="Edit sentinel"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={busyAction === `del_alert_${alert.id}`}
                              onClick={() => void handleDeleteAlert(alert)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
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
          </div>
        </div>
      )}
    </div>
  );
};

export default AlertsWatchlist;
