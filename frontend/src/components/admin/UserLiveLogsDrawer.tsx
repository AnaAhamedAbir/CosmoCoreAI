import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Terminal,
  X,
  Pause,
  Play,
  Trash2,
  Copy,
  Download,
  Search,
  Radio,
  Bot,
  Layers,
  Check,
  ArrowDownToLine,
  SlidersHorizontal,
} from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { type AdminUserItem } from '@/services/adminService';
import {
  userLogsService,
  type UserLogEntry,
  type UserLogStreamState,
} from '@/services/userLogsService';

interface UserLiveLogsDrawerProps {
  user: AdminUserItem;
  onClose: () => void;
}

type LevelFilter = 'ALL' | 'INFO' | 'WARNING' | 'ERROR';

const MAX_CLIENT_LOGS = 500;

const SERVICE_BADGE_COLORS: Record<string, string> = {
  Trading: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  Bots: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'Grid Bot': 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  'Lead-Lag Bot': 'bg-lime-500/15 text-lime-300 border-lime-500/30',
  Arbitrage: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'Order Block Bot': 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  Forex: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  'Forex ML': 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Backtest: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  OrderFlow: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  'Quant AI': 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
  'AI Foundry': 'bg-pink-500/15 text-pink-300 border-pink-500/30',
  'ML Studio': 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Portfolio: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  Billing: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  Sentinels: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Alerts: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

function getServiceBadgeClass(service: string): string {
  return SERVICE_BADGE_COLORS[service] || 'bg-slate-500/15 text-slate-300 border-slate-500/30';
}

function getLevelBadgeClass(level: string): string {
  const upper = (level || 'INFO').toUpperCase();
  if (upper === 'ERROR' || upper === 'CRITICAL') {
    return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  }
  if (upper === 'WARNING') {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
}

function getSourceLabel(source: string): string {
  const low = (source || 'api').toLowerCase();
  if (low === 'ws') return 'WS';
  if (low === 'bot') return 'BOT';
  if (low === 'celery') return 'WORKER';
  if (low === 'backend') return 'SYS';
  return 'API';
}

function formatLogTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--:--:--';
    return d.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

const UserLiveLogsDrawer: React.FC<UserLiveLogsDrawerProps> = ({ user, onClose }) => {
  const { isPhoneMobileUI } = useDeviceProfile();
  const [logs, setLogs] = useState<UserLogEntry[]>([]);
  const [streamState, setStreamState] = useState<UserLogStreamState>('connecting');
  const [linkedBots, setLinkedBots] = useState<number>(user.bot_count || 0);
  const [selectedService, setSelectedService] = useState<string>('ALL');
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('ALL');
  const [searchText, setSearchText] = useState<string>('');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [autoScroll, setAutoScroll] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState<boolean>(false);

  const isPausedRef = useRef<boolean>(false);
  const pausedBufferRef = useRef<UserLogEntry[]>([]);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    isPausedRef.current = isPaused;
    if (!isPaused && pausedBufferRef.current.length > 0) {
      const buffered = pausedBufferRef.current;
      pausedBufferRef.current = [];
      setLogs((prev) => {
        const merged = [...prev, ...buffered];
        return merged.length > MAX_CLIENT_LOGS ? merged.slice(-MAX_CLIENT_LOGS) : merged;
      });
    }
  }, [isPaused]);

  // Close drawer on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Dedicated real-time WebSocket stream with automatic reconnect + REST fallback
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let backoffMs = 1500;

    setLogs([]);
    setSelectedService('ALL');
    setStreamState('connecting');
    pausedBufferRef.current = [];

    const appendEntry = (entry: UserLogEntry) => {
      if (isPausedRef.current) {
        pausedBufferRef.current.push(entry);
        if (pausedBufferRef.current.length > MAX_CLIENT_LOGS) {
          pausedBufferRef.current = pausedBufferRef.current.slice(-MAX_CLIENT_LOGS);
        }
        return;
      }
      setLogs((prev) => {
        const next = [...prev, entry];
        return next.length > MAX_CLIENT_LOGS ? next.slice(-MAX_CLIENT_LOGS) : next;
      });
    };

    const connect = async () => {
      if (!active) return;
      try {
        const wsUrl = await userLogsService.buildStreamUrl(user.id);
        if (!active || !wsUrl) {
          setStreamState('reconnecting');
          return;
        }

        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!active) return;
          backoffMs = 1500;
          setStreamState('live');
          if (pingTimer !== null) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              try {
                ws.send('ping');
              } catch {
                // ignore ping error
              }
            }
          }, 20000);
        };

        ws.onmessage = (event) => {
          if (!active) return;
          try {
            const msg = JSON.parse(event.data);
            if (msg?.type === 'history' && Array.isArray(msg.logs)) {
              if (typeof msg.bot_count === 'number') {
                setLinkedBots(msg.bot_count);
              }
              setLogs((prev) => {
                if (prev.length === 0) {
                  return (msg.logs as UserLogEntry[]).slice(-MAX_CLIENT_LOGS);
                }
                const seen = new Set(
                  prev.map((e) => `${e.ts}|${e.service}|${e.source}|${e.message}`)
                );
                const merged = [...prev];
                for (const item of msg.logs as UserLogEntry[]) {
                  const sig = `${item.ts}|${item.service}|${item.source}|${item.message}`;
                  if (!seen.has(sig)) {
                    seen.add(sig);
                    merged.push(item);
                  }
                }
                merged.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')));
                return merged.slice(-MAX_CLIENT_LOGS);
              });
            } else if (msg?.type === 'log' && msg.entry) {
              appendEntry(msg.entry as UserLogEntry);
            }
          } catch {
            // ignore non-JSON frames
          }
        };

        ws.onerror = () => {
          // onclose handles reconnect cleanly
        };

        ws.onclose = () => {
          if (pingTimer !== null) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!active) return;
          setStreamState('reconnecting');
          reconnectTimer = window.setTimeout(() => {
            backoffMs = Math.min(backoffMs * 2, 10000);
            void connect();
          }, backoffMs);
        };
      } catch {
        if (!active) return;
        // Fallback REST hydration so Owner still sees recent logs if WS handshake fails transiently
        try {
          const hist = await userLogsService.getHistory(user.id, 80);
          if (active) {
            setLinkedBots(hist.bot_count);
            setLogs(hist.logs.slice(-MAX_CLIENT_LOGS));
          }
        } catch {
          // ignore
        }
        setStreamState('reconnecting');
        reconnectTimer = window.setTimeout(() => {
          backoffMs = Math.min(backoffMs * 2, 10000);
          void connect();
        }, backoffMs);
      }
    };

    void connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore close error
        }
      }
    };
  }, [user.id]);

  // Compute strictly the services this user has actively touched
  const activeServices = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of logs) {
      const svc = entry.service || 'Backend';
      counts.set(svc, (counts.get(svc) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [logs]);

  const errorCount = useMemo(
    () => logs.filter((l) => l.level === 'ERROR' || l.level === 'CRITICAL').length,
    [logs]
  );

  const warningCount = useMemo(
    () => logs.filter((l) => l.level === 'WARNING').length,
    [logs]
  );

  const filteredLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return logs.filter((entry) => {
      if (selectedService !== 'ALL' && entry.service !== selectedService) return false;
      if (levelFilter === 'ERROR' && entry.level !== 'ERROR' && entry.level !== 'CRITICAL') return false;
      if (levelFilter === 'WARNING' && entry.level !== 'WARNING') return false;
      if (levelFilter === 'INFO' && entry.level !== 'INFO' && entry.level !== 'DEBUG') return false;
      if (q) {
        const hay = `${entry.service} ${entry.source} ${entry.level} ${entry.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, selectedService, levelFilter, searchText]);

  // Smooth auto-scroll when new entries arrive
  useEffect(() => {
    if (!autoScroll || isPaused) return;
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [filteredLogs, autoScroll, isPaused]);

  const formatPlainLogs = useCallback(() => {
    return filteredLogs
      .map(
        (l) =>
          `[${l.ts}] [${l.service}] [${getSourceLabel(l.source)}] [${l.level}] ${l.message}`
      )
      .join('\n');
  }, [filteredLogs]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatPlainLogs());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownload = () => {
    const blob = new Blob([formatPlainLogs()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `user_${user.id}_live_logs_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (isPhoneMobileUI && typeof document !== 'undefined') {
    return createPortal(
      <div
        className="cosmo-phone-glass-backdrop fixed inset-0 z-[99996] flex items-end justify-center bg-slate-950/65"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="cosmo-phone-glass-sheet w-full h-[92dvh] flex flex-col rounded-t-[24px] border-t border-x border-cyan-500/30 bg-[#090d16]/95 text-slate-100 shadow-[0_-20px_60px_rgba(0,0,0,0.75)] overflow-hidden"
        >
          {/* Top Accent + Drag Handle */}
          <div className="h-[2px] w-full bg-gradient-to-r from-cyan-500 via-emerald-500 to-indigo-500 flex-shrink-0" />
          <div className="flex justify-center pt-2 pb-1 flex-shrink-0">
            <div className="w-10 h-1 rounded-full bg-slate-600/80" />
          </div>

          {/* Compact Mobile Header */}
          <div className="px-3.5 pb-2.5 border-b border-white/10 bg-[#0d1322]/85 flex-shrink-0 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Terminal className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="text-[13px] font-extrabold text-white truncate max-w-[140px]">
                      {user.full_name || 'Trader'}
                    </h2>
                    {user.is_online ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        On
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-bold uppercase bg-slate-500/20 text-slate-400 border border-slate-500/30">
                        Off
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-bold uppercase border ${
                        streamState === 'live'
                          ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      <Radio className={`w-2.5 h-2.5 ${streamState === 'live' ? 'animate-pulse' : ''}`} />
                      {streamState === 'live' ? 'Live' : streamState === 'connecting' ? 'Conn' : 'Sync'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 truncate mt-0.5">
                    <span className="truncate">{user.email}</span>
                    <span>·</span>
                    <span className="font-mono text-cyan-400 uppercase flex-shrink-0">{user.plan_tier}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5 flex-shrink-0">
                      <Bot className="w-3 h-3 text-emerald-400" />
                      {linkedBots}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  className={`h-8 px-2 rounded-xl border text-[10px] font-bold inline-flex items-center gap-1 ${
                    isPaused
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-white/5 text-slate-200 border-white/10'
                  }`}
                >
                  {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  <span>{isPaused ? 'Go' : 'Live'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileToolsOpen((v) => !v)}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center ${
                    mobileToolsOpen
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : 'bg-white/5 text-slate-300 border-white/10'
                  }`}
                  aria-label="Toggle log tools"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-xl bg-white/5 text-slate-300 border border-white/10 flex items-center justify-center"
                  aria-label="Close live logs"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {mobileToolsOpen && (
              <div className="grid grid-cols-4 gap-1.5 pt-1.5 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setAutoScroll((a) => !a)}
                  className={`h-8 rounded-xl border text-[10px] font-bold inline-flex items-center justify-center gap-1 ${
                    autoScroll
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  <span>Auto</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="h-8 rounded-xl bg-white/5 text-slate-200 border border-white/10 text-[10px] font-bold inline-flex items-center justify-center gap-1"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Done' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="h-8 rounded-xl bg-white/5 text-slate-200 border border-white/10 text-[10px] font-bold inline-flex items-center justify-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>.log</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLogs([]);
                    setSelectedService('ALL');
                  }}
                  className="h-8 rounded-xl bg-rose-500/10 text-rose-300 border border-rose-500/30 text-[10px] font-bold inline-flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            )}
          </div>

          {/* Scrollable Active Services + Level Filter + Search */}
          <div className="px-3 py-2 border-b border-white/10 bg-[#0b101d] space-y-2 flex-shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedService('ALL')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex-shrink-0 ${
                  selectedService === 'ALL'
                    ? 'bg-cyan-500 text-black border-cyan-400'
                    : 'bg-white/5 text-slate-300 border-white/10'
                }`}
              >
                All ({logs.length})
              </button>
              {activeServices.map(([svc, count]) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => setSelectedService(svc)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border flex-shrink-0 ${
                    selectedService === svc
                      ? 'bg-white text-black border-white'
                      : getServiceBadgeClass(svc)
                  }`}
                >
                  {svc} ({count})
                </button>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-xl p-0.5 bg-black/40 border border-white/10 text-[10px] font-bold">
              {(['ALL', 'INFO', 'WARNING', 'ERROR'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={`py-1 rounded-lg transition-colors ${
                    levelFilter === lvl
                      ? lvl === 'ERROR'
                        ? 'bg-rose-500 text-white'
                        : lvl === 'WARNING'
                          ? 'bg-amber-500 text-black'
                          : 'bg-cyan-500 text-black'
                      : 'text-slate-400'
                  }`}
                >
                  {lvl === 'WARNING' ? 'WARN' : lvl}
                  {lvl === 'ERROR' && errorCount > 0 ? ` (${errorCount})` : ''}
                  {lvl === 'WARNING' && warningCount > 0 ? ` (${warningCount})` : ''}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search service, endpoint, error..."
                className="w-full h-8 pl-8 pr-7 text-[11px] rounded-xl bg-black/40 border border-white/10 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Mobile Log Stream Body */}
          <div
            ref={logContainerRef}
            className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-3 py-2.5 font-mono text-[10.5px] space-y-1.5 bg-[#060911]"
          >
            {filteredLogs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 py-10 px-3 space-y-2">
                <Terminal className="w-7 h-7 text-slate-600" />
                <p className="text-xs font-semibold text-slate-400">
                  {logs.length === 0
                    ? 'Listening for live service activity...'
                    : 'No logs match the selected filter.'}
                </p>
              </div>
            ) : (
              filteredLogs.map((entry, idx) => (
                <div
                  key={`${entry.ts}_${idx}`}
                  className={`rounded-xl border px-2.5 py-2 space-y-1 ${
                    entry.level === 'ERROR' || entry.level === 'CRITICAL'
                      ? 'bg-rose-500/10 border-rose-500/25'
                      : entry.level === 'WARNING'
                        ? 'bg-amber-500/5 border-amber-500/20'
                        : 'bg-white/[0.02] border-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[9.5px] text-slate-500">{formatLogTime(entry.ts)}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${getServiceBadgeClass(
                        entry.service
                      )}`}
                    >
                      {entry.service}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-white/5 text-slate-400 border border-white/10">
                      {getSourceLabel(entry.source)}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${getLevelBadgeClass(
                        entry.level
                      )}`}
                    >
                      {entry.level}
                    </span>
                  </div>
                  <p className="text-slate-200 break-all leading-relaxed">{entry.message}</p>
                </div>
              ))
            )}
          </div>

          {/* Mobile Footer */}
          <div className="px-3.5 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#0b101d] flex items-center justify-between text-[10px] text-slate-400 flex-shrink-0">
            <span>
              <strong className="text-white">{filteredLogs.length}</strong> / {logs.length} events
            </span>
            <span className="text-emerald-400 font-mono">Zero-Trust · 0B Disk</span>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return (
    <div className="fixed inset-0 z-[1000] flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Slide-Over Terminal Drawer */}
      <div className="relative z-10 w-full max-w-4xl h-full bg-[#090d16] border-l border-white/10 shadow-2xl flex flex-col text-slate-100">
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-white/10 bg-[#0d1322] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400">
                <Terminal className="w-4 h-4" />
              </span>
              <h2 className="text-base font-extrabold text-white truncate">
                {user.full_name || 'Trader'} — Dedicated Live Backend Logs
              </h2>
              {user.is_online ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Online
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-500/20 text-slate-400 border border-slate-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  Offline
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                  streamState === 'live'
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                <Radio className={`w-3 h-3 ${streamState === 'live' ? 'animate-pulse' : ''}`} />
                {streamState === 'live'
                  ? 'Live Stream'
                  : streamState === 'connecting'
                  ? 'Connecting...'
                  : 'Reconnecting...'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1.5">
              <span>{user.email}</span>
              <span>•</span>
              <span className="uppercase font-mono text-cyan-400">{user.plan_tier}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Bot className="w-3.5 h-3.5 text-emerald-400" />
                {linkedBots} linked bot{linkedBots === 1 ? '' : 's'}
              </span>
              <span>•</span>
              <span className="text-slate-500">Zero-Trust Redaction Active</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              title={isPaused ? 'Resume live stream' : 'Pause live stream'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isPaused
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
              }`}
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {isPaused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={() => setAutoScroll((a) => !a)}
              title="Toggle auto-scroll"
              className={`p-1.5 rounded-lg border transition-colors ${
                autoScroll
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-white/5 text-slate-400 border-white/10 hover:bg-white/10'
              }`}
            >
              <ArrowDownToLine className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCopy}
              title="Copy visible logs"
              className="p-1.5 rounded-lg bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10 transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              title="Download .log file"
              className="p-1.5 rounded-lg bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10 transition-colors"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLogs([]);
                setSelectedService('ALL');
              }}
              title="Clear console view"
              className="p-1.5 rounded-lg bg-white/5 text-slate-300 border border-white/10 hover:bg-rose-500/20 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close drawer (Esc)"
              className="p-1.5 rounded-lg bg-white/5 text-slate-300 border border-white/10 hover:bg-white/15 transition-colors ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dynamic Active Services Bar — shows ONLY services this user actually uses */}
        <div className="px-5 py-3 border-b border-white/10 bg-[#0b101d] space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              Active Services:
            </span>
            <button
              type="button"
              onClick={() => setSelectedService('ALL')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                selectedService === 'ALL'
                  ? 'bg-cyan-500 text-black border-cyan-400 font-bold'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
              }`}
            >
              All ({logs.length})
            </button>
            {activeServices.length === 0 ? (
              <span className="text-xs text-slate-500 italic">
                Waiting for this user&apos;s next service call...
              </span>
            ) : (
              activeServices.map(([svc, count]) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => setSelectedService(svc)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                    selectedService === svc
                      ? 'bg-white text-black border-white font-bold shadow-sm'
                      : `${getServiceBadgeClass(svc)} hover:brightness-125`
                  }`}
                >
                  {svc} ({count})
                </button>
              ))
            )}
          </div>

          {/* Level Filters + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="inline-flex rounded-lg p-0.5 bg-black/40 border border-white/10 text-xs font-semibold w-fit">
              {(['ALL', 'INFO', 'WARNING', 'ERROR'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    levelFilter === lvl
                      ? lvl === 'ERROR'
                        ? 'bg-rose-500 text-white'
                        : lvl === 'WARNING'
                        ? 'bg-amber-500 text-black font-bold'
                        : 'bg-cyan-500 text-black font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                  {lvl === 'ERROR' && errorCount > 0 ? ` (${errorCount})` : ''}
                  {lvl === 'WARNING' && warningCount > 0 ? ` (${warningCount})` : ''}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search service, endpoint, error..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-black/40 border border-white/10 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
              />
            </div>
          </div>
        </div>

        {/* Monospace Log Stream Container */}
        <div
          ref={logContainerRef}
          className="flex-1 overflow-y-auto px-4 py-3 font-mono text-xs space-y-1.5 bg-[#060911]"
        >
          {filteredLogs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 py-16 space-y-2">
              <Terminal className="w-8 h-8 text-slate-600" />
              <p className="text-sm font-semibold text-slate-400">
                {logs.length === 0
                  ? 'Listening for live service activity...'
                  : 'No logs match the selected service/level filter.'}
              </p>
              <p className="text-xs text-slate-500 max-w-md">
                এই ইউজার যেকোনো সার্ভিস (API, WebSocket, Bot, Backtest বা Celery Worker) ব্যবহার করলেই
                শুধুমাত্র সেই সার্ভিসের লগ রিয়েল-টাইমে এখানে দেখাবে।
              </p>
            </div>
          ) : (
            filteredLogs.map((entry, idx) => (
              <div
                key={`${entry.ts}_${idx}`}
                className={`flex items-start gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                  entry.level === 'ERROR' || entry.level === 'CRITICAL'
                    ? 'bg-rose-500/10 border-rose-500/25'
                    : entry.level === 'WARNING'
                    ? 'bg-amber-500/5 border-amber-500/20'
                    : 'bg-white/[0.02] border-white/[0.04] hover:bg-white/[0.04]'
                }`}
              >
                <span className="text-slate-500 select-none flex-shrink-0">
                  {formatLogTime(entry.ts)}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border flex-shrink-0 ${getServiceBadgeClass(
                    entry.service
                  )}`}
                >
                  {entry.service}
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-white/5 text-slate-400 border border-white/10 flex-shrink-0">
                  {getSourceLabel(entry.source)}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border flex-shrink-0 ${getLevelBadgeClass(
                    entry.level
                  )}`}
                >
                  {entry.level}
                </span>
                <span className="text-slate-200 break-all leading-relaxed">{entry.message}</span>
              </div>
            ))
          )}
        </div>

        {/* Footer Status Bar */}
        <div className="px-5 py-2.5 border-t border-white/10 bg-[#0b101d] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div>
            Showing <strong className="text-white">{filteredLogs.length}</strong> of{' '}
            <strong className="text-white">{logs.length}</strong> events (max {MAX_CLIENT_LOGS} in view)
          </div>
          <div className="flex items-center gap-3">
            <span>Hybrid Mode: 40-line 5m Redis ring + Live Pub/Sub</span>
            <span className="text-emerald-400">0B Disk</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserLiveLogsDrawer;
