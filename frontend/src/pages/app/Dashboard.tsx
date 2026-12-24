import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell,
    Sector,
} from 'recharts';
import {
    Wallet,
    TrendingUp,
    TrendingDown,
    Cpu,
    Activity,
    RefreshCw,
    ArrowUpRight,
    Zap,
    KeyRound,
    ShieldAlert,
    BarChart3,
    Layers,
    PieChart as PieChartIcon,
    FlaskConical,
    Sparkles,
    ChevronRight,
    Play,
    Square,
    ShieldCheck,
    CheckCircle2,
    Circle,
    History,
    OctagonAlert,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import { useLatencyGuard } from '@/context/LatencyGuardContext';
import {
    getDashboardSummary,
    stopAllDashboardBots,
    toggleUnifiedBot,
    DashboardSummary,
    BotSummary,
    BotEngineType,
} from '@/services/dashboard';
import { getPerformanceMetrics, PerformanceMetrics } from '@/services/analytics';
import { botService, type BotLiveStateSnapshot } from '@/services/botService';
import SmartStopBotModal from '@/components/features/bots/SmartStopBotModal';
import WhaleMovementWidget from './WhaleMovementWidget';
import SystemHealthWidget from '@/components/features/system/SystemHealthWidget';
import MarketStatusWidget from '@/components/features/market/MarketStatusWidget';
import EconomicCalendarWidget from '@/components/features/market/EconomicCalendarWidget';
import LiveMarketPulseBar from '@/components/features/dashboard/LiveMarketPulseBar';
import SaasQuotaAndActivityPanel from '@/components/features/dashboard/SaasQuotaAndActivityPanel';
import MobileDashboardShell from '@/components/features/dashboard/MobileDashboardShell';
import AccountRiskGuardPanel from '@/components/features/settings/AccountRiskGuardPanel';
import { useMarketStore } from '@/store/marketStore';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';
import { refreshAccessTokenSingleFlight } from '@/utils/authSession';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';

const formatCurrencyValue = (val: number, showSign = false): string => {
    const safeVal = Number.isFinite(val) ? val : 0;
    const abs = Math.abs(safeVal);
    const formatted =
        abs >= 100_000
            ? abs.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })
            : abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (safeVal < 0) return `-$${formatted}`;
    if (showSign && safeVal > 0) return `+$${formatted}`;
    return `$${formatted}`;
};

const AnimatedNumber: React.FC<{
    value: number;
    isCurrency?: boolean;
    signedCurrency?: boolean;
    suffix?: string;
    decimals?: number;
}> = ({ value, isCurrency = false, signedCurrency = false, suffix = '', decimals = 1 }) => {
    const [displayValue, setDisplayValue] = useState<number>(() => (isThermalGuardActive() ? value : 0));
    const hasAnimatedRef = useRef(false);

    useEffect(() => {
        if (isThermalGuardActive() || hasAnimatedRef.current) {
            setDisplayValue(value);
            return;
        }
        if (value === 0) {
            setDisplayValue(0);
            return;
        }
        hasAnimatedRef.current = true;
        const duration = 650;
        const startTime = performance.now();
        let rafId = 0;

        const step = (now: number) => {
            const progress = Math.min(1, (now - startTime) / duration);
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplayValue(value * eased);
            if (progress < 1) {
                rafId = requestAnimationFrame(step);
            } else {
                setDisplayValue(value);
            }
        };

        rafId = requestAnimationFrame(step);
        return () => cancelAnimationFrame(rafId);
    }, [value]);

    if (isCurrency) {
        return <span className="tabular-nums">{formatCurrencyValue(displayValue, signedCurrency)}</span>;
    }

    return (
        <span className="tabular-nums">
            {displayValue.toLocaleString(undefined, {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
            })}
            {suffix}
        </span>
    );
};

interface KpiCardProps {
    title: string;
    value: number;
    isCurrency?: boolean;
    signedCurrency?: boolean;
    suffix?: string;
    decimals?: number;
    change?: number;
    subtext?: string;
    badge?: string;
    icon: React.ReactNode;
    accentColor: 'cyan' | 'emerald' | 'indigo' | 'purple' | 'rose';
    compact?: boolean;
    onClick?: () => void;
}

const KPI_ACCENT_STYLES: Record<
    KpiCardProps['accentColor'],
    { bar: string; iconBg: string; borderHover: string }
> = {
    cyan: {
        bar: 'from-cyan-400 to-blue-500',
        iconBg: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/25',
        borderHover: 'hover:border-cyan-500/45',
    },
    emerald: {
        bar: 'from-emerald-400 to-teal-500',
        iconBg: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/25',
        borderHover: 'hover:border-emerald-500/45',
    },
    indigo: {
        bar: 'from-indigo-400 to-blue-600',
        iconBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/25',
        borderHover: 'hover:border-indigo-500/45',
    },
    purple: {
        bar: 'from-purple-400 to-fuchsia-500',
        iconBg: 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/25',
        borderHover: 'hover:border-purple-500/45',
    },
    rose: {
        bar: 'from-rose-400 to-red-500',
        iconBg: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/25',
        borderHover: 'hover:border-rose-500/45',
    },
};

const KpiCard: React.FC<KpiCardProps> = ({
    title,
    value,
    isCurrency = false,
    signedCurrency = false,
    suffix = '',
    decimals = 1,
    change,
    subtext,
    badge,
    icon,
    accentColor,
    compact = false,
    onClick,
}) => {
    const styles = KPI_ACCENT_STYLES[accentColor];
    return (
        <div
            onClick={onClick}
            className={`relative group rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 ${styles.borderHover} overflow-hidden transition-all duration-200 shadow-sm hover:shadow-md dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] ${
                compact ? 'p-3.5' : 'p-4 lg:p-5'
            } ${onClick ? 'cursor-pointer' : ''}`}
        >
            <div className={`h-[2px] w-full absolute top-0 left-0 bg-gradient-to-r ${styles.bar} opacity-80`} />

            <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400 truncate">
                            {title}
                        </p>
                        {badge && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[9px] font-mono font-black uppercase text-slate-600 dark:text-cyan-300 shrink-0">
                                {badge}
                            </span>
                        )}
                    </div>
                    <h3
                        className={`${
                            compact ? 'text-xl mt-1' : 'text-2xl xl:text-[26px] mt-1.5'
                        } font-black tracking-tight text-slate-900 dark:text-white font-mono truncate`}
                    >
                        <AnimatedNumber
                            value={value}
                            isCurrency={isCurrency}
                            signedCurrency={signedCurrency}
                            suffix={suffix}
                            decimals={decimals}
                        />
                    </h3>
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                        {change !== undefined && (
                            <span
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10.5px] font-mono font-extrabold border ${
                                    change >= 0
                                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {change >= 0 ? '▲' : '▼'} {Math.abs(change).toFixed(2)}%
                            </span>
                        )}
                        {subtext && (
                            <span className="text-[11px] font-mono text-slate-500 dark:text-gray-400 truncate">
                                {subtext}
                            </span>
                        )}
                    </div>
                </div>

                <div className={`p-2.5 rounded-xl border shrink-0 ${styles.iconBg}`}>
                    {icon}
                </div>
            </div>
        </div>
    );
};

const ActiveShape = (props: any) => {
    const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill, payload } = props;
    return (
        <g>
            <text x={cx} y={cy - 8} dy={6} textAnchor="middle" fill={fill} className="text-sm font-black font-mono dark:fill-white">
                {payload.name}
            </text>
            <text x={cx} y={cy + 12} dy={6} textAnchor="middle" fill="#94A3B8" className="text-xs font-mono font-bold">
                {`$${Number(payload.value || 0).toLocaleString()}`}
            </text>
            <Sector
                cx={cx}
                cy={cy}
                innerRadius={innerRadius}
                outerRadius={outerRadius + 7}
                startAngle={startAngle}
                endAngle={endAngle}
                fill={fill}
            />
            <Sector
                cx={cx}
                cy={cy}
                startAngle={startAngle}
                endAngle={endAngle}
                innerRadius={outerRadius + 10}
                outerRadius={outerRadius + 12}
                fill={fill}
            />
        </g>
    );
};

const ENGINE_META: Record<BotEngineType, { label: string; view: AppView; badgeClass: string }> = {
    wall_hunter: {
        label: 'WallHunter',
        view: AppView.ORDER_FLOW_HEATMAP,
        badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    },
    standard: {
        label: 'Bot Lab',
        view: AppView.BOT_LAB,
        badgeClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
    },
    grid: {
        label: 'Grid',
        view: AppView.GRID_BOT,
        badgeClass: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    },
    lead_lag: {
        label: 'Lead-Lag',
        view: AppView.LEAD_LAG_BOT,
        badgeClass: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
    },
    arbitrage: {
        label: 'Arbitrage',
        view: AppView.ARBITRAGE_BOT,
        badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    },
};

const DashboardSkeleton: React.FC = () => (
    <div className="space-y-5 animate-pulse p-1">
        <div className="h-24 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10" />
            ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {[1, 2, 3].map((i) => (
                <div key={i} className="h-36 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10" />
            ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 h-80 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10" />
            <div className="lg:col-span-4 h-80 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10" />
        </div>
    </div>
);

const Dashboard: React.FC = () => {
    const navigate = useNavigate();
    const { theme } = useTheme();
    const { userProfile, apiKeys } = useSettings();
    const { showToast } = useToast();
    const { confirmIfHighLatency } = useLatencyGuard();
    const { activeMarket, setGlobalSymbol } = useMarketStore();
    const deviceProfile = useDeviceProfile();
    const isPhoneMobileUI = deviceProfile.isPhoneMobileUI;
    const isThermalGuard = deviceProfile.isThermalGuardActive;

    const COLORS = ['#06B6D4', '#6366F1', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];

    const axisColor = theme === 'dark' ? '#94A3B8' : '#64748B';
    const gridColor = theme === 'dark' ? 'rgba(148,163,184,0.12)' : '#E2E8F0';
    const tooltipStyle =
        theme === 'dark'
            ? {
                  backgroundColor: '#0a101d',
                  border: '1px solid rgba(6, 182, 212, 0.35)',
                  borderRadius: '12px',
                  color: '#F8FAFC',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.6)',
              }
            : {
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #CBD5E1',
                  borderRadius: '12px',
                  color: '#0F172A',
                  boxShadow: '0 10px 25px rgba(15,23,42,0.08)',
              };

    const [activeIndex, setActiveIndex] = useState<number | null>(null);
    const [dashboardData, setDashboardData] = useState<DashboardSummary | null>(null);
    const [analyticsData, setAnalyticsData] = useState<PerformanceMetrics | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isSyncingExchanges, setIsSyncingExchanges] = useState(false);
    const [wsStatus, setWsStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
    const [activeTimeframe, setActiveTimeframe] = useState<'1W' | '1M' | '1Y' | 'ALL'>('1M');
    const [botFilter, setBotFilter] = useState<'all' | 'active' | BotEngineType>('all');
    const [togglingBotKey, setTogglingBotKey] = useState<string | null>(null);
    const [smartStopTarget, setSmartStopTarget] = useState<{ bot: BotSummary; liveState: BotLiveStateSnapshot } | null>(null);
    const [isSmartStopping, setIsSmartStopping] = useState(false);
    const [isStoppingAll, setIsStoppingAll] = useState(false);
    const [activityTab, setActivityTab] = useState<'trades' | 'monitors'>('trades');
    const requestSeqRef = useRef(0);
    const coldSyncRetriesRef = useRef(0);
    const lastSummaryFetchedAtRef = useRef(0);
    const fetchDashboardRef = useRef<(manual?: boolean, syncLive?: boolean, tfOverride?: '1W' | '1M' | '1Y' | 'ALL') => Promise<void>>(async () => {});

    const onPieEnter = useCallback((_: any, index: number) => {
        setActiveIndex(index);
    }, []);

    const onPieLeave = useCallback(() => {
        setActiveIndex(null);
    }, []);

    const fetchDashboard = useCallback(
        async (manual = false, syncLive = false, tfOverride?: '1W' | '1M' | '1Y' | 'ALL') => {
            const seq = ++requestSeqRef.current;
            if (manual) setIsRefreshing(true);
            if (syncLive) setIsSyncingExchanges(true);
            try {
                const tf = tfOverride ?? activeTimeframe;
                const [data, analytics] = await Promise.all([
                    getDashboardSummary(tf, syncLive),
                    getPerformanceMetrics().catch(() => null),
                ]);
                // Ignore stale out-of-order responses
                if (seq !== requestSeqRef.current) return;
                lastSummaryFetchedAtRef.current = Date.now();
                setDashboardData(data);
                setLoadError(null);
                if (data.equity_source === 'live_exchange' || data.equity_source === 'synced_balance') {
                    coldSyncRetriesRef.current = 0;
                }
                if (analytics) setAnalyticsData(analytics);
                if (syncLive) {
                    showToast(
                        data.equity_source === 'live_exchange'
                            ? `Synced live exchange equity: ${formatCurrencyValue(data.total_equity)}`
                            : data.equity_source === 'synced_balance'
                                ? `Showing latest synced balance: ${formatCurrencyValue(data.total_equity)}`
                                : 'Dashboard refreshed with latest database state.',
                        'success'
                    );
                }
            } catch (error) {
                if (seq !== requestSeqRef.current) return;
                console.error('Failed to fetch dashboard data:', error);
                setLoadError('Unable to reach the trading server. Your account & balances are safe — click Retry.');
                if (manual || syncLive) {
                    showToast('Failed to refresh dashboard data.', 'error');
                }
            } finally {
                if (seq === requestSeqRef.current) {
                    setIsLoading(false);
                    setIsRefreshing(false);
                    setIsSyncingExchanges(false);
                }
            }
        },
        [activeTimeframe, showToast]
    );

    useEffect(() => {
        fetchDashboardRef.current = fetchDashboard;
    }, [fetchDashboard]);

    useEffect(() => {
        void fetchDashboard(false, false, activeTimeframe);
    }, [activeTimeframe, fetchDashboard]);

    // Gentle auto-retry when user has connected API keys but cold-start exchange fetch is still warming in background
    // (runs even if paper bots temporarily showed paper_wallet equity)
    useEffect(() => {
        if (!dashboardData) return;
        const hasKeys = (dashboardData.connected_exchanges_count || 0) > 0;
        const hasExchangeEquity =
            dashboardData.equity_source === 'live_exchange' || dashboardData.equity_source === 'synced_balance';
        if (!hasKeys || hasExchangeEquity) return;
        if (coldSyncRetriesRef.current >= 2) return;

        const attempt = coldSyncRetriesRef.current + 1;
        const delayMs = attempt === 1 ? 3500 : 6500;
        const timer = setTimeout(() => {
            coldSyncRetriesRef.current = attempt;
            void fetchDashboard(false, false, activeTimeframe);
        }, delayMs);

        return () => clearTimeout(timer);
    }, [dashboardData, activeTimeframe, fetchDashboard]);

    useEffect(() => {
        let cancelled = false;
        let ws: WebSocket | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let retryAttempt = 0;

        const scheduleReconnect = (forceAuthRefresh = false) => {
            if (cancelled) return;
            setWsStatus('reconnecting');
            if (typeof document !== 'undefined' && document.hidden) return;
            if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
            if (reconnectTimer) clearTimeout(reconnectTimer);
            const delayMs = Math.min(20000, 3000 * Math.pow(2, Math.min(retryAttempt, 3)));
            retryAttempt += 1;
            reconnectTimer = setTimeout(async () => {
                if (cancelled) return;
                if (forceAuthRefresh) {
                    await refreshAccessTokenSingleFlight().catch(() => null);
                }
                if (!cancelled) void connect();
            }, delayMs);
        };

        const connect = async () => {
            if (cancelled) return;
            if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
                return;
            }
            const wsUrl = await buildAuthenticatedWsUrl('/api/v1/dashboard/ws');
            if (cancelled) return;
            if (!wsUrl) {
                scheduleReconnect(false);
                return;
            }

            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                if (!cancelled) {
                    retryAttempt = 0;
                    setWsStatus('live');
                }
            };
            ws.onclose = (ev) => {
                ws = null;
                if (ev.code === 4003) {
                    // Forbidden / suspended account — do not spin reconnect loop
                    if (!cancelled) setWsStatus('reconnecting');
                    return;
                }
                scheduleReconnect(ev.code === 4001);
            };
            ws.onerror = () => {
                if (!cancelled) setWsStatus('reconnecting');
            };
            ws.onmessage = (event) => {
                try {
                    const message = JSON.parse(event.data);
                    if (message.type === 'DASHBOARD_UPDATE' && message.data) {
                        let shouldRefreshCurve = false;
                        // Only merge partial WS deltas once full REST summary is loaded;
                        // never allow a transient cache miss to wipe live/synced equity to $0.
                        setDashboardData((prev) => {
                            if (!prev) return prev;
                            const incoming = message.data as Partial<DashboardSummary>;
                            const nextConnected =
                                incoming.connected_exchanges_count ?? prev.connected_exchanges_count ?? 0;
                            const wouldWipeLiveEquity =
                                nextConnected > 0 &&
                                prev.total_equity > 0 &&
                                (prev.equity_source === 'live_exchange' || prev.equity_source === 'synced_balance') &&
                                incoming.equity_source === 'none' &&
                                (incoming.total_equity ?? 0) === 0;

                            if (wouldWipeLiveEquity) {
                                return {
                                    ...prev,
                                    ...incoming,
                                    total_equity: prev.total_equity,
                                    equity_source: 'synced_balance',
                                    exchange_equity: prev.exchange_equity,
                                    total_profit_24h: prev.total_profit_24h,
                                    equity_change_24h: prev.equity_change_24h,
                                    profit_change_24h: prev.profit_change_24h,
                                };
                            }
                            // If cold-start transitioned from none/paper -> live_exchange, refresh equity curve once
                            if (
                                (prev.equity_source === 'none' || prev.equity_source === 'paper_wallet') &&
                                (incoming.equity_source === 'live_exchange' || incoming.equity_source === 'synced_balance') &&
                                (!prev.portfolio_value || prev.portfolio_value.length < 2)
                            ) {
                                shouldRefreshCurve = true;
                            }
                            return { ...prev, ...incoming };
                        });
                        if (shouldRefreshCurve && Date.now() - lastSummaryFetchedAtRef.current > 4000) {
                            void fetchDashboardRef.current(false, false);
                        }
                    }
                } catch (err) {
                    console.error('WS Message Error', err);
                }
            };
        };

        const handleWakeup = () => {
            if (cancelled) return;
            if (typeof document !== 'undefined' && document.hidden) return;
            if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
            // Reconnect immediately if WS dropped while tab slept
            if (!ws || (ws.readyState !== WebSocket.OPEN && ws.readyState !== WebSocket.CONNECTING)) {
                retryAttempt = 0;
                if (reconnectTimer) clearTimeout(reconnectTimer);
                void connect();
            }
            // Refresh summary if tab was idle/away for >= 15s
            if (Date.now() - lastSummaryFetchedAtRef.current >= 15000) {
                void fetchDashboardRef.current(false, false);
            }
        };

        document.addEventListener('visibilitychange', handleWakeup);
        window.addEventListener('online', handleWakeup);
        void connect();

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', handleWakeup);
            window.removeEventListener('online', handleWakeup);
            if (reconnectTimer) clearTimeout(reconnectTimer);
            if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
                ws.close();
            }
        };
    }, []);

    const goToView = useCallback(
        (view: AppView, section?: string) => {
            const base = getPathFromView(view);
            navigate(section ? `${base}/${section}` : base);
        },
        [navigate]
    );

    const executeUnifiedBotAction = async (
        bot: BotSummary,
        nextAction: 'start' | 'stop',
        options?: { confirmHighLatency?: boolean; liquidatePositions?: boolean; cancelExchangeOrders?: boolean }
    ) => {
        const key = `${bot.engine}-${bot.id}`;
        setTogglingBotKey(key);
        try {
            await toggleUnifiedBot(bot, nextAction, options);
            const suffix =
                nextAction === 'start'
                    ? 'started successfully.'
                    : options?.liquidatePositions
                        ? 'stopped (position closed at market).'
                        : options?.cancelExchangeOrders === false
                            ? 'stopped (open position kept intact).'
                            : 'stopped successfully.';
            showToast(`${bot.name} ${suffix}`, nextAction === 'start' ? 'success' : 'info');
            await fetchDashboard(false, false);
        } catch (err: any) {
            const detail = err?.response?.data?.detail || err?.message || `Failed to ${nextAction} bot`;
            showToast(String(detail), 'error');
        } finally {
            setTogglingBotKey(null);
        }
    };

    const handleToggleBot = async (e: React.MouseEvent, bot: BotSummary) => {
        e.stopPropagation();
        const isRunning = bot.status === 'active';
        const nextAction: 'start' | 'stop' = isRunning ? 'stop' : 'start';

        if (bot.engine === 'arbitrage' && nextAction === 'start') {
            goToView(AppView.ARBITRAGE_BOT);
            return;
        }

        if (nextAction === 'stop' && (bot.engine === 'standard' || bot.engine === 'wall_hunter')) {
            try {
                const liveState = await botService.getBotLiveState(bot.id);
                if (liveState?.has_open_position) {
                    setSmartStopTarget({ bot, liveState });
                    return;
                }
            } catch {
                // Fall through to standard stop if live-state lookup fails
            }
            await executeUnifiedBotAction(bot, 'stop');
            return;
        }

        let overriddenHighLatency = false;
        if (nextAction === 'start') {
            const verdict = await confirmIfHighLatency({
                actionLabel: `Start ${bot.name}`,
                details: `${bot.market} • ${bot.strategy} (${bot.is_paper_trading ? 'Paper' : 'LIVE'})`,
            });
            if (!verdict.proceed) return;
            overriddenHighLatency = verdict.overriddenHighLatency;
        }

        await executeUnifiedBotAction(bot, nextAction, { confirmHighLatency: overriddenHighLatency });
    };

    const handleStopAllBots = async () => {
        if (!window.confirm('Stop all active trading bots across all engines immediately?')) return;
        setIsStoppingAll(true);
        try {
            const res = await stopAllDashboardBots();
            if (!res.errors || res.errors.length === 0) {
                showToast(
                    res.stopped_count > 0
                        ? `Stopped ${res.stopped_count} active bot(s) across all engines.`
                        : 'All active bots across all engines stopped.',
                    'info'
                );
            } else {
                showToast(`Stop signal sent (${res.errors.length} engine stop(s) reported an issue).`, 'error');
            }
            await fetchDashboard(false, false);
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to stop bots.', 'error');
        } finally {
            setIsStoppingAll(false);
        }
    };

    const displayName = useMemo(() => {
        const raw = userProfile?.fullName?.trim();
        if (raw && raw !== 'Loading...') return raw.split(' ')[0];
        const uname = userProfile?.username?.trim();
        if (uname && uname !== '...') return uname;
        return 'Trader';
    }, [userProfile?.fullName, userProfile?.username]);

    const totalPortfolioValue = dashboardData?.total_equity || 0;
    const equitySource = dashboardData?.equity_source || 'none';
    const profit24h = dashboardData?.total_profit_24h || 0;
    const equityChange24h = dashboardData?.equity_change_24h || 0;
    const totalBots = dashboardData?.active_bots || 0;
    const totalBotsConfigured = dashboardData?.total_bots_count ?? (dashboardData?.bots?.length || 0);
    const winRate = dashboardData?.avg_win_rate || 0;
    const bots = dashboardData?.bots || [];
    const recentBacktests = dashboardData?.recent_backtests || [];
    const recentTrades = dashboardData?.recent_trades || [];
    const activeMonitors = dashboardData?.active_monitors || [];
    const portfolioValueData = dashboardData?.portfolio_value || [];
    const portfolioAllocationData = dashboardData?.portfolio_allocation || [];
    const enabledSettingsKeysCount = useMemo(
        () => apiKeys.filter((k) => k.isEnabled !== false).length,
        [apiKeys]
    );
    const connectedKeysCount =
        dashboardData !== null
            ? dashboardData.connected_exchanges_count || 0
            : enabledSettingsKeysCount;

    const filteredBots = useMemo(() => {
        if (botFilter === 'all') return bots;
        if (botFilter === 'active') return bots.filter((b) => b.status === 'active');
        return bots.filter((b) => b.engine === botFilter);
    }, [bots, botFilter]);

    const curveDeltaPct = useMemo(() => {
        if (portfolioValueData.length < 2) return null;
        const first = Number(portfolioValueData[0]?.value || 0);
        const last = Number(portfolioValueData[portfolioValueData.length - 1]?.value || 0);
        if (first <= 0) return null;
        return ((last - first) / first) * 100;
    }, [portfolioValueData]);

    const equitySourceBadge = useMemo(() => {
        if (equitySource === 'live_exchange') return { label: 'LIVE EXCHANGE', cls: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300' };
        if (equitySource === 'synced_balance') return { label: 'SYNCED', cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300' };
        if (equitySource === 'paper_wallet') return { label: 'PAPER WALLET', cls: 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300' };
        if (connectedKeysCount > 0) return { label: 'SYNCING API', cls: 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300' };
        return { label: 'CONNECT API', cls: 'bg-slate-200/80 dark:bg-white/10 border-slate-300 dark:border-white/15 text-slate-600 dark:text-gray-300' };
    }, [equitySource, connectedKeysCount]);

    const pulseInfo = useMemo(() => {
        if (equityChange24h > 0.1 || profit24h > 0) {
            return {
                label: 'Positive Momentum',
                dot: 'bg-emerald-500',
                badge: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
            };
        }
        if (equityChange24h < -0.1 || profit24h < 0) {
            return {
                label: 'Drawdown Watch',
                dot: 'bg-rose-500',
                badge: 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300',
            };
        }
        return {
            label: 'Neutral Session',
            dot: 'bg-cyan-500',
            badge: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-700 dark:text-cyan-300',
        };
    }, [equityChange24h, profit24h]);

    // Show interactive onboarding checklist only until core desk setup is complete
    const onboardingSteps = useMemo(
        () => [
            {
                id: 'api',
                done: connectedKeysCount > 0,
                label: 'Connect Exchange API Key',
                sub: 'Pull real balances & live execution',
                action: () => goToView(AppView.SETTINGS, 'api-keys'),
            },
            {
                id: 'backtest',
                done: recentBacktests.length > 0,
                label: 'Validate Strategy in Backtester',
                sub: 'Verify Sharpe & Drawdown before capital',
                action: () => goToView(AppView.BACKTESTER),
            },
            {
                id: 'bot',
                done: totalBotsConfigured > 0,
                label: 'Deploy WallHunter or Quant Bot',
                sub: 'Start Paper or Live automated execution',
                action: () => goToView(AppView.ORDER_FLOW_HEATMAP),
            },
        ],
        [connectedKeysCount, recentBacktests.length, totalBotsConfigured, goToView]
    );
    const completedOnboarding = onboardingSteps.filter((s) => s.done).length;
    const showOnboarding = completedOnboarding < onboardingSteps.length;

    const quickActions = [
        {
            label: 'WallHunter L2',
            sub: 'Orderbook Sniper',
            icon: <Zap className="w-4 h-4 text-amber-500" />,
            view: AppView.ORDER_FLOW_HEATMAP,
            accent: 'hover:border-amber-500/50 bg-amber-500/5 dark:bg-amber-500/10',
        },
        {
            label: 'Bot Lab',
            sub: 'All Automation',
            icon: <Cpu className="w-4 h-4 text-cyan-500" />,
            view: AppView.BOT_LAB,
            accent: 'hover:border-cyan-500/50 bg-cyan-500/5 dark:bg-cyan-500/10',
        },
        {
            label: 'Market Trade',
            sub: 'Smart Brackets',
            icon: <TrendingUp className="w-4 h-4 text-emerald-500" />,
            view: AppView.MARKET,
            accent: 'hover:border-emerald-500/50 bg-emerald-500/5 dark:bg-emerald-500/10',
        },
        {
            label: 'Backtester',
            sub: 'Simulate Edge',
            icon: <FlaskConical className="w-4 h-4 text-indigo-500" />,
            view: AppView.BACKTESTER,
            accent: 'hover:border-indigo-500/50 bg-indigo-500/5 dark:bg-indigo-500/10',
        },
        {
            label: 'AI Foundry',
            sub: 'Auto-ML Models',
            icon: <Sparkles className="w-4 h-4 text-purple-500" />,
            view: AppView.AI_FOUNDRY,
            accent: 'hover:border-purple-500/50 bg-purple-500/5 dark:bg-purple-500/10',
        },
        {
            label: 'Portfolio',
            sub: 'Multi-Exchange',
            icon: <PieChartIcon className="w-4 h-4 text-pink-500" />,
            view: AppView.PORTFOLIO,
            accent: 'hover:border-pink-500/50 bg-pink-500/5 dark:bg-pink-500/10',
        },
    ];

    if (isLoading && !dashboardData) {
        return isPhoneMobileUI ? (
            <div className="h-full overflow-y-auto p-3">
                <DashboardSkeleton />
            </div>
        ) : (
            <DashboardSkeleton />
        );
    }

    if (loadError && !dashboardData) {
        return (
            <div className={isPhoneMobileUI ? 'h-full overflow-y-auto p-3 flex items-center justify-center' : ''}>
            <div className="w-full rounded-2xl bg-white dark:bg-[#070b14] border border-rose-500/35 p-6 sm:p-8 text-center space-y-3 shadow-sm">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-500 flex items-center justify-center mx-auto">
                    <ShieldAlert className="w-5 h-5" />
                </div>
                <h2 className="text-base font-black text-slate-900 dark:text-white">
                    Dashboard Temporarily Unavailable
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-gray-400 max-w-md mx-auto">
                    {loadError}
                </p>
                <button
                    type="button"
                    onClick={() => fetchDashboard(true, false)}
                    disabled={isRefreshing}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-mono font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>{isRefreshing ? 'Retrying...' : 'Retry Now'}</span>
                </button>
            </div>
            </div>
        );
    }

    if (isPhoneMobileUI) {
        return (
            <>
                <MobileDashboardShell
                    displayName={displayName}
                    wsStatus={wsStatus}
                    equitySource={equitySource}
                    equitySourceBadge={equitySourceBadge}
                    pulseInfo={pulseInfo}
                    planTier={userProfile?.plan_tier}
                    isSuperuser={userProfile?.is_superuser}
                    connectedKeysCount={connectedKeysCount}
                    isRefreshing={isRefreshing}
                    isSyncingExchanges={isSyncingExchanges}
                    loadError={loadError}
                    onRefresh={() => fetchDashboard(true, false)}
                    onSyncExchanges={() => fetchDashboard(true, true)}
                    goToView={goToView}
                    setGlobalSymbol={setGlobalSymbol}
                    activeMarket={activeMarket}
                    dashboardData={dashboardData}
                    analyticsData={analyticsData}
                    totalPortfolioValue={totalPortfolioValue}
                    profit24h={profit24h}
                    equityChange24h={equityChange24h}
                    totalBots={totalBots}
                    totalBotsConfigured={totalBotsConfigured}
                    winRate={winRate}
                    bots={bots}
                    filteredBots={filteredBots}
                    botFilter={botFilter}
                    setBotFilter={setBotFilter}
                    togglingBotKey={togglingBotKey}
                    onToggleBot={handleToggleBot}
                    isStoppingAll={isStoppingAll}
                    onStopAllBots={handleStopAllBots}
                    recentTrades={recentTrades}
                    activeMonitors={activeMonitors}
                    recentBacktests={recentBacktests}
                    activityTab={activityTab}
                    setActivityTab={setActivityTab}
                    portfolioValueData={portfolioValueData}
                    portfolioAllocationData={portfolioAllocationData}
                    activeTimeframe={activeTimeframe}
                    setActiveTimeframe={setActiveTimeframe}
                    curveDeltaPct={curveDeltaPct}
                    onboardingSteps={onboardingSteps}
                    completedOnboarding={completedOnboarding}
                    showOnboarding={showOnboarding}
                    axisColor={axisColor}
                    gridColor={gridColor}
                    tooltipStyle={tooltipStyle}
                    formatCurrencyValue={formatCurrencyValue}
                    engineMeta={ENGINE_META}
                />
                <SmartStopBotModal
                    isOpen={Boolean(smartStopTarget)}
                    botName={smartStopTarget?.bot.name || 'Trading Bot'}
                    symbol={smartStopTarget?.liveState.symbol || smartStopTarget?.bot.market}
                    isPaperTrading={smartStopTarget?.liveState.is_paper_trading ?? smartStopTarget?.bot.is_paper_trading}
                    tradingMode={smartStopTarget?.liveState.trading_mode}
                    position={smartStopTarget?.liveState.position}
                    isSubmitting={isSmartStopping}
                    onClose={() => !isSmartStopping && setSmartStopTarget(null)}
                    onConfirmKeepPosition={async () => {
                        if (!smartStopTarget) return;
                        setIsSmartStopping(true);
                        try {
                            await executeUnifiedBotAction(smartStopTarget.bot, 'stop', {
                                liquidatePositions: false,
                                cancelExchangeOrders: false,
                            });
                            setSmartStopTarget(null);
                        } finally {
                            setIsSmartStopping(false);
                        }
                    }}
                    onConfirmClosePosition={async () => {
                        if (!smartStopTarget) return;
                        setIsSmartStopping(true);
                        try {
                            await executeUnifiedBotAction(smartStopTarget.bot, 'stop', {
                                liquidatePositions: true,
                                cancelExchangeOrders: true,
                            });
                            setSmartStopTarget(null);
                        } finally {
                            setIsSmartStopping(false);
                        }
                    }}
                />
            </>
        );
    }

    return (
        <div className={`${isPhoneMobileUI ? 'space-y-3.5' : 'space-y-5'} pb-4`}>
            {loadError && dashboardData && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-mono text-amber-700 dark:text-amber-300">
                    <span>{loadError}</span>
                    <button
                        type="button"
                        onClick={() => fetchDashboard(true, false)}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-black uppercase cursor-pointer shrink-0"
                    >
                        Retry
                    </button>
                </div>
            )}
            {/* ── Top SaaS Command Header Bar ────────────────────────────────────── */}
            <div className="relative rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-cyan-500/25 p-4 lg:p-5 shadow-sm dark:shadow-[0_12px_32px_rgba(0,0,0,0.55)] overflow-hidden">
                <div className="h-[2px] w-full absolute top-0 left-0 bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400 opacity-85" />

                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-black uppercase tracking-wider">
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        wsStatus === 'live' ? 'bg-emerald-400' : 'bg-amber-400'
                                    } ${!isThermalGuard ? 'animate-pulse' : ''}`}
                                />
                                {wsStatus === 'live' ? 'Live Telemetry' : wsStatus === 'connecting' ? 'Connecting WS' : 'Reconnecting'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-black uppercase ${equitySourceBadge.cls}`}>
                                {equitySourceBadge.label}
                            </span>
                            {userProfile?.plan_tier && (
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.SETTINGS, 'billing')}
                                    className="px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-black uppercase cursor-pointer"
                                >
                                    {userProfile.is_superuser ? 'OWNER UNLIMITED' : `${userProfile.plan_tier} PLAN`}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => goToView(AppView.SETTINGS, 'api-keys')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                                title="Manage Exchange API Keys"
                            >
                                <KeyRound className="w-3 h-3 text-cyan-500" />
                                <span>
                                    {connectedKeysCount} {connectedKeysCount === 1 ? 'Exchange' : 'Exchanges'}
                                </span>
                            </button>
                        </div>

                        <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
                            <span>Command Center</span>
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-gray-400">
                            Welcome back, <span className="text-cyan-600 dark:text-cyan-300 font-bold">{displayName}</span>. Monitor live exchange capital, multi-engine bots, derivatives funding, and execution risk in real time.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-mono font-bold ${pulseInfo.badge}`}>
                            <span className={`w-2 h-2 rounded-full ${pulseInfo.dot} ${!isThermalGuard ? 'animate-pulse' : ''}`} />
                            <span>{pulseInfo.label}</span>
                        </div>

                        {connectedKeysCount > 0 && (
                            <button
                                type="button"
                                onClick={() => fetchDashboard(true, true)}
                                disabled={isSyncingExchanges}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-black transition-colors cursor-pointer disabled:opacity-50"
                                title="Fetch fresh live balances from connected exchanges"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingExchanges ? 'animate-spin' : ''}`} />
                                <span>{isSyncingExchanges ? 'Syncing...' : 'Sync Exchanges'}</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => fetchDashboard(true, false)}
                            disabled={isRefreshing}
                            className="p-2 rounded-xl bg-slate-100 dark:bg-[#0a101d] hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 transition-colors cursor-pointer disabled:opacity-50"
                            title="Refresh Dashboard Metrics"
                        >
                            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`} />
                        </button>

                        <button
                            type="button"
                            onClick={() => goToView(AppView.ORDER_FLOW_HEATMAP)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110 text-white text-xs font-mono font-black uppercase tracking-wider shadow-[0_4px_16px_rgba(6,182,212,0.3)] transition-all cursor-pointer active:scale-95"
                        >
                            <Zap className="w-3.5 h-3.5 fill-current" />
                            <span>Open WallHunter</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* ── Interactive Desk Readiness Banner (Only shown until setup complete) ── */}
            {showOnboarding && (
                <div className="rounded-2xl bg-gradient-to-r from-cyan-500/[0.08] via-indigo-500/[0.08] to-emerald-500/[0.06] border border-cyan-500/30 p-4 shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                        <div>
                            <h2 className="text-sm font-black text-slate-900 dark:text-white tracking-tight">
                                Activate Your Live Trading Desk ({completedOnboarding}/{onboardingSteps.length} Complete)
                            </h2>
                            <p className="text-xs text-slate-600 dark:text-gray-300">
                                Complete these quick steps to stream live balances, equity history, and automated execution telemetry.
                            </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-[10.5px] font-mono font-black self-start sm:self-center">
                            {Math.round((completedOnboarding / onboardingSteps.length) * 100)}% READY
                        </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {onboardingSteps.map((step) => (
                            <button
                                key={step.id}
                                type="button"
                                onClick={step.action}
                                className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                    step.done
                                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                                        : 'bg-white/80 dark:bg-[#070b14]/90 border-slate-200 dark:border-white/10 hover:border-cyan-500/50'
                                }`}
                            >
                                {step.done ? (
                                    <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                                ) : (
                                    <Circle className="w-5 h-5 text-cyan-500 shrink-0" />
                                )}
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-black text-slate-900 dark:text-white truncate">{step.label}</p>
                                    <p className="text-[10.5px] text-slate-500 dark:text-gray-400 truncate">{step.sub}</p>
                                </div>
                                <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" />
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* ── Row 1: 4 Real Live KPI Cards ───────────────────────────────────── */}
            <div className={`grid ${isPhoneMobileUI ? 'grid-cols-2 gap-2.5' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'}`}>
                <KpiCard
                    title="Total Equity"
                    value={totalPortfolioValue}
                    isCurrency
                    change={dashboardData?.equity_change_24h}
                    badge={
                        equitySource === 'live_exchange'
                            ? 'Live'
                            : equitySource === 'synced_balance'
                                ? 'Synced'
                                : equitySource === 'paper_wallet'
                                    ? 'Paper'
                                    : connectedKeysCount > 0
                                        ? 'Syncing'
                                        : undefined
                    }
                    subtext={
                        equitySource === 'live_exchange'
                            ? `${connectedKeysCount} exchange${connectedKeysCount === 1 ? '' : 's'}`
                            : equitySource === 'synced_balance'
                                ? `${connectedKeysCount} exchange${connectedKeysCount === 1 ? '' : 's'} • synced`
                                : equitySource === 'paper_wallet'
                                    ? 'paper bots'
                                    : connectedKeysCount > 0
                                        ? isSyncingExchanges
                                            ? 'Syncing exchange...'
                                            : 'Click Sync Exchanges'
                                        : 'Connect exchange'
                    }
                    icon={<Wallet className={isPhoneMobileUI ? 'w-4 h-4' : 'w-5 h-5'} />}
                    accentColor="cyan"
                    compact={isPhoneMobileUI}
                    onClick={() => goToView(AppView.PORTFOLIO)}
                />
                <KpiCard
                    title="24h Net PnL"
                    value={profit24h}
                    isCurrency
                    signedCurrency
                    change={dashboardData?.profit_change_24h}
                    subtext={
                        dashboardData?.unrealized_bot_pnl
                            ? `Bots ${formatCurrencyValue(dashboardData.unrealized_bot_pnl, true)}`
                            : '24h realized + mark'
                    }
                    icon={
                        profit24h >= 0 ? (
                            <TrendingUp className={isPhoneMobileUI ? 'w-4 h-4' : 'w-5 h-5'} />
                        ) : (
                            <TrendingDown className={isPhoneMobileUI ? 'w-4 h-4' : 'w-5 h-5'} />
                        )
                    }
                    accentColor={profit24h >= 0 ? 'emerald' : 'rose'}
                    compact={isPhoneMobileUI}
                />
                <KpiCard
                    title="Active Bot Fleet"
                    value={totalBots}
                    decimals={0}
                    subtext={`${totalBotsConfigured} total • ${dashboardData?.active_monitors_count ?? 0} guards`}
                    icon={<Cpu className={isPhoneMobileUI ? 'w-4 h-4' : 'w-5 h-5'} />}
                    accentColor="indigo"
                    compact={isPhoneMobileUI}
                    onClick={() => goToView(AppView.BOT_LAB)}
                />
                <KpiCard
                    title="Execution Win Rate"
                    value={winRate}
                    suffix="%"
                    decimals={1}
                    change={dashboardData?.win_rate_change_24h || undefined}
                    subtext={
                        analyticsData && analyticsData.total_trades > 0
                            ? `${analyticsData.total_trades} trades • PF ${(dashboardData?.profit_factor || 0).toFixed(2)}`
                            : 'Closed executions'
                    }
                    icon={<Activity className={isPhoneMobileUI ? 'w-4 h-4' : 'w-5 h-5'} />}
                    accentColor="purple"
                    compact={isPhoneMobileUI}
                />
            </div>

            {/* ── Account-Level Daily Max Loss Kill-Switch Live Banner ─────────── */}
            <AccountRiskGuardPanel
                mode="banner"
                onOpenSettings={() => goToView(AppView.SETTINGS, 'risk-guard')}
            />

            {/* ── Row 2: Live Market Intelligence Pulse (F&G, Funding/OI, Latency, Top Tape) ── */}
            <LiveMarketPulseBar />

            {/* ── Row 3: Equity Curve + Capital Allocation ───────────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Portfolio Performance Curve */}
                <div className="lg:col-span-8 min-w-0 overflow-hidden rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex flex-col">
                    <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                    Portfolio Equity Curve
                                </h2>
                                {curveDeltaPct !== null && (
                                    <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-black border ${
                                            curveDeltaPct >= 0
                                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                                                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {curveDeltaPct >= 0 ? '+' : ''}
                                        {curveDeltaPct.toFixed(2)}% ({activeTimeframe})
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-gray-400">
                                Verified snapshot &amp; closed-execution progression (zero simulated curves)
                            </p>
                        </div>

                        <div className="flex bg-slate-100 dark:bg-[#0a101d] p-0.5 rounded-lg border border-slate-200 dark:border-white/10 gap-0.5">
                            {(['1W', '1M', '1Y', 'ALL'] as const).map((t) => (
                                <button
                                    key={t}
                                    type="button"
                                    onClick={() => setActiveTimeframe(t)}
                                    className={`text-[11px] font-mono px-2.5 py-1 rounded-md font-extrabold transition-all cursor-pointer ${
                                        t === activeTimeframe
                                            ? 'bg-cyan-500 text-slate-950 shadow'
                                            : 'text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {t}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="h-64 sm:h-72 w-full min-w-0 min-h-[240px] overflow-hidden">
                        {portfolioValueData.length >= 2 ? (
                            <ResponsiveContainer debounce={0} width="100%" height="100%">
                                <AreaChart data={portfolioValueData}>
                                    <defs>
                                        <linearGradient id="portfolioGradientSaaS" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
                                            <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                                    <XAxis dataKey="name" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} dy={8} />
                                    <YAxis
                                        stroke={axisColor}
                                        tickFormatter={(value) => {
                                            const n = Number(value);
                                            return Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toFixed(0)}`;
                                        }}
                                        fontSize={11}
                                        tickLine={false}
                                        axisLine={false}
                                        width={54}
                                    />
                                    <Tooltip
                                        contentStyle={tooltipStyle}
                                        formatter={(val: any) => [formatCurrencyValue(Number(val || 0)), 'Equity']}
                                        cursor={{ stroke: '#06B6D4', strokeWidth: 1, strokeDasharray: '4 4' }}
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="value"
                                        stroke="#06B6D4"
                                        strokeWidth={2.5}
                                        fillOpacity={1}
                                        fill="url(#portfolioGradientSaaS)"
                                        isAnimationActive={!isThermalGuard}
                                        activeDot={{ r: 5, strokeWidth: 2, stroke: '#06B6D4', fill: '#fff' }}
                                    />
                                </AreaChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center rounded-xl bg-slate-50 dark:bg-[#0a101d]/60 border border-dashed border-slate-200 dark:border-white/10 p-6">
                                <BarChart3 className="w-8 h-8 text-cyan-500/60 mb-2" />
                                <p className="text-sm font-bold text-slate-700 dark:text-gray-200">
                                    Building Your Real Equity History
                                </p>
                                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1 max-w-sm">
                                    We never display synthetic curves. Connect an exchange API key or complete bot trades to record verified live NAV snapshots automatically.
                                </p>
                                <div className="flex items-center gap-2 mt-3">
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.SETTINGS, 'api-keys')}
                                        className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-xs font-mono font-bold cursor-pointer"
                                    >
                                        Connect Exchange
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.BACKTESTER)}
                                        className="px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 text-xs font-mono font-bold cursor-pointer"
                                    >
                                        Run Backtest
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Capital Allocation Donut */}
                <div className="lg:col-span-4 min-w-0 overflow-hidden rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex flex-col">
                    <div className="flex items-center justify-between mb-2">
                        <div>
                            <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                Capital Allocation
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-gray-400">
                                {equitySource === 'live_exchange'
                                    ? 'Live exchange holdings'
                                    : equitySource === 'synced_balance'
                                        ? 'Synced exchange holdings'
                                        : 'Active bot capital split'}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => goToView(AppView.PORTFOLIO)}
                            className="text-[11px] font-mono font-bold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                        >
                            <span>Portfolio</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                    </div>

                    {portfolioAllocationData.length > 0 ? (() => {
                        const totalAlloc = portfolioAllocationData.reduce((acc, item) => acc + Number(item.value || 0), 0);
                        const displayTotal =
                            equitySource === 'live_exchange' || equitySource === 'synced_balance'
                                ? Math.max(totalPortfolioValue, totalAlloc)
                                : totalAlloc || totalPortfolioValue;
                        const pctDenom = displayTotal > 0 ? displayTotal : totalAlloc;
                        return (
                            <>
                                <div className="h-[205px] w-full min-w-0 overflow-hidden relative">
                                    {activeIndex === null && (
                                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                                            <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-gray-400 font-bold">
                                                Total
                                            </span>
                                            <span className="text-sm font-mono font-black text-slate-900 dark:text-white">
                                                {formatCurrencyValue(displayTotal)}
                                            </span>
                                        </div>
                                    )}
                                    <ResponsiveContainer debounce={0} width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={portfolioAllocationData}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={56}
                                                outerRadius={76}
                                                dataKey="value"
                                                isAnimationActive={!isThermalGuard}
                                                {...({ activeIndex: activeIndex !== null ? activeIndex : undefined } as any)}
                                                activeShape={ActiveShape}
                                                onMouseEnter={onPieEnter}
                                                onMouseLeave={onPieLeave}
                                                paddingAngle={4}
                                                cornerRadius={4}
                                            >
                                                {portfolioAllocationData.map((_, index) => (
                                                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} stroke="none" />
                                                ))}
                                            </Pie>
                                        </PieChart>
                                    </ResponsiveContainer>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-white/10">
                                    {portfolioAllocationData.slice(0, 6).map((item, idx) => {
                                        const pct = pctDenom > 0 ? ((Number(item.value || 0) / pctDenom) * 100).toFixed(0) : '0';
                                        return (
                                            <div
                                                key={`${item.name}-${idx}`}
                                                className="flex items-center justify-between text-[11px] font-mono px-2 py-1 rounded-lg bg-slate-50 dark:bg-[#0a101d]"
                                            >
                                                <span className="flex items-center gap-1.5 truncate text-slate-700 dark:text-gray-300 font-bold">
                                                    <span
                                                        className="w-2 h-2 rounded-full shrink-0"
                                                        style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                                                    />
                                                    <span className="truncate">{item.name}</span>
                                                </span>
                                                <span className="text-slate-500 dark:text-gray-400 shrink-0 ml-1 tabular-nums">
                                                    {pct}%
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        );
                    })() : (
                        <div className="flex-1 flex flex-col items-center justify-center text-center rounded-xl bg-slate-50 dark:bg-[#0a101d]/60 border border-dashed border-slate-200 dark:border-white/10 p-6 min-h-[220px]">
                            <PieChartIcon className="w-8 h-8 text-indigo-500/60 mb-2" />
                            <p className="text-sm font-bold text-slate-700 dark:text-gray-200">No Live Holdings Yet</p>
                            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1 max-w-[220px]">
                                Add a read/trade exchange API key to visualize real spot &amp; stablecoin distribution.
                            </p>
                            <button
                                type="button"
                                onClick={() => goToView(AppView.PORTFOLIO)}
                                className="mt-2.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-xs font-mono font-bold cursor-pointer"
                            >
                                Open Portfolio
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Row 4: Balanced Operations Grid ────────────────────────────────── */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left Column (7/12): Unified Interactive Bot Fleet + Trades/Monitors + Risk Analytics + Recent Backtests */}
                <div className="lg:col-span-7 space-y-4">
                    {/* Unified Bot Fleet Matrix (Interactive Start/Stop across all 4 engines) */}
                    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                        <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-600 dark:text-cyan-300">
                                    <Cpu className="w-4 h-4" />
                                </div>
                                <div>
                                    <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                        Unified Bot Fleet
                                    </h2>
                                    <p className="text-[11px] text-slate-500 dark:text-gray-400">
                                        {totalBots > 0
                                            ? `${totalBots} running of ${totalBotsConfigured} bots across all engines`
                                            : totalBotsConfigured > 0
                                                ? `${totalBotsConfigured} configured bots ready to deploy`
                                                : 'No bots deployed yet'}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                {totalBots > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleStopAllBots}
                                        disabled={isStoppingAll}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[11px] font-mono font-black cursor-pointer disabled:opacity-50"
                                    >
                                        <OctagonAlert className="w-3.5 h-3.5" />
                                        <span>{isStoppingAll ? 'Stopping...' : 'Stop All'}</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.BOT_LAB)}
                                    className="text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                                >
                                    <span>Manage All</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>

                        {/* Engine Filter Pills */}
                        {bots.length > 0 && (
                            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2.5 custom-scrollbar">
                                {(
                                    [
                                        { id: 'all', label: `All (${totalBotsConfigured})` },
                                        { id: 'active', label: `Running (${totalBots})` },
                                        { id: 'wall_hunter', label: 'WallHunter' },
                                        { id: 'standard', label: 'Standard' },
                                        { id: 'grid', label: 'Grid' },
                                        { id: 'lead_lag', label: 'Lead-Lag' },
                                        { id: 'arbitrage', label: 'Arbitrage' },
                                    ] as const
                                ).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setBotFilter(tab.id)}
                                        className={`px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-bold whitespace-nowrap transition-colors cursor-pointer border ${
                                            botFilter === tab.id
                                                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                                : 'bg-slate-100 dark:bg-[#0a101d] border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 hover:border-cyan-500/40'
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        {filteredBots.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {filteredBots.slice(0, 8).map((bot) => {
                                    const isRunning = bot.status === 'active';
                                    const isProfit = bot.pnl >= 0;
                                    const progressWidth = Math.min(Math.max(Math.abs(bot.pnl_percent) * 4, 8), 100);
                                    const engineMeta = ENGINE_META[bot.engine] || ENGINE_META.standard;
                                    const botKey = `${bot.engine}-${bot.id}`;
                                    const isToggling = togglingBotKey === botKey;

                                    return (
                                        <div
                                            key={botKey}
                                            onClick={() => goToView(engineMeta.view)}
                                            className={`p-3.5 rounded-xl border transition-all cursor-pointer group ${
                                                isRunning
                                                    ? 'bg-slate-50 dark:bg-[#0a101d] border-cyan-500/30 hover:border-cyan-500/60'
                                                    : 'bg-slate-50/70 dark:bg-[#0a101d]/60 border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                                        <span
                                                            className={`w-2 h-2 rounded-full shrink-0 ${
                                                                isRunning ? 'bg-emerald-500' : 'bg-slate-400'
                                                            } ${isRunning && !isThermalGuard ? 'animate-pulse' : ''}`}
                                                        />
                                                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase border ${engineMeta.badgeClass}`}>
                                                            {engineMeta.label}
                                                        </span>
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase border ${
                                                                bot.is_paper_trading
                                                                    ? 'bg-slate-200/80 dark:bg-white/5 text-slate-600 dark:text-gray-300 border-slate-300/60 dark:border-white/10'
                                                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                                            }`}
                                                        >
                                                            {bot.is_paper_trading ? 'PAPER' : 'LIVE'}
                                                        </span>
                                                    </div>
                                                    <h4 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-300 transition-colors truncate">
                                                        {bot.name}
                                                    </h4>
                                                    <p className="text-[11px] font-mono text-slate-500 dark:text-gray-400 truncate">
                                                        {bot.market} • {bot.strategy}
                                                    </p>
                                                </div>

                                                <div className="flex flex-col items-end gap-1.5 shrink-0 font-mono">
                                                    <div className="text-right">
                                                        <p
                                                            className={`font-black text-sm tabular-nums ${
                                                                isProfit
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : 'text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {formatCurrencyValue(bot.pnl, true)}
                                                        </p>
                                                        <p className="text-[10px] text-slate-500 dark:text-gray-400 tabular-nums">
                                                            {bot.pnl_percent >= 0 ? '+' : ''}
                                                            {bot.pnl_percent}%
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleToggleBot(e, bot)}
                                                        disabled={isToggling}
                                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black uppercase border transition-colors cursor-pointer disabled:opacity-50 ${
                                                            isRunning
                                                                ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-600 dark:text-rose-300'
                                                                : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                                        }`}
                                                        title={isRunning ? `Stop ${bot.name}` : `Start ${bot.name}`}
                                                    >
                                                        {isRunning ? <Square className="w-2.5 h-2.5 fill-current" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                                                        <span>{isToggling ? '...' : isRunning ? 'Stop' : 'Start'}</span>
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="w-full bg-slate-200 dark:bg-white/10 h-1 rounded-full mt-2.5 overflow-hidden">
                                                <div
                                                    className={`h-full rounded-full transition-all duration-300 ${
                                                        isProfit ? 'bg-emerald-500' : 'bg-rose-500'
                                                    }`}
                                                    style={{ width: `${progressWidth}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 p-6 text-center space-y-2.5">
                                <Layers className="w-7 h-7 text-cyan-500/60 mx-auto" />
                                <div>
                                    <p className="text-sm font-bold text-slate-800 dark:text-gray-200">
                                        {bots.length > 0 ? 'No Bots Match This Filter' : 'No Bots Deployed Yet'}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                                        Deploy a WallHunter L2 orderbook sniper, Grid Bot, Lead-Lag bot, or custom strategy.
                                    </p>
                                </div>
                                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.ORDER_FLOW_HEATMAP)}
                                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-mono font-bold cursor-pointer"
                                    >
                                        ⚡ Launch WallHunter
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => goToView(AppView.BOT_LAB)}
                                        className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-700 dark:text-cyan-300 text-xs font-mono font-bold cursor-pointer"
                                    >
                                        Open Bot Lab
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Active Protection Monitors & Recent Executions */}
                    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-300">
                                    {activityTab === 'trades' ? <History className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                                </div>
                                <div>
                                    <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                        {activityTab === 'trades' ? 'Recent Executions' : 'Active Trade Guards'}
                                    </h2>
                                    <p className="text-[11px] text-slate-500 dark:text-gray-400">
                                        {activityTab === 'trades'
                                            ? 'Verified bot fills and closed P&L ledger'
                                            : 'Live Smart Chase, Trailing SL & OTOCO monitors'}
                                    </p>
                                </div>
                            </div>

                            <div className="flex bg-slate-100 dark:bg-[#0a101d] p-0.5 rounded-lg border border-slate-200 dark:border-white/10 gap-0.5">
                                <button
                                    type="button"
                                    onClick={() => setActivityTab('trades')}
                                    className={`text-[11px] font-mono px-2.5 py-1 rounded-md font-extrabold cursor-pointer ${
                                        activityTab === 'trades'
                                            ? 'bg-cyan-500 text-slate-950'
                                            : 'text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    Trades ({recentTrades.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActivityTab('monitors')}
                                    className={`text-[11px] font-mono px-2.5 py-1 rounded-md font-extrabold cursor-pointer ${
                                        activityTab === 'monitors'
                                            ? 'bg-cyan-500 text-slate-950'
                                            : 'text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    Guards ({dashboardData?.active_monitors_count ?? activeMonitors.length})
                                </button>
                            </div>
                        </div>

                        {activityTab === 'trades' ? (
                            recentTrades.length > 0 ? (
                                <div className="space-y-2">
                                    {recentTrades.slice(0, 6).map((t) => {
                                        const isBuy = t.side === 'BUY' || t.side === 'LONG';
                                        const isProfit = t.pnl >= 0;
                                        return (
                                            <div
                                                key={`${t.source}-${t.id}`}
                                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/10 font-mono"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <span
                                                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-black border shrink-0 ${
                                                            isBuy
                                                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                                                : 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300'
                                                        }`}
                                                    >
                                                        {t.side}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                            {t.symbol}{' '}
                                                            <span className="text-[10px] font-normal text-slate-500 dark:text-gray-400">
                                                                ({t.status})
                                                            </span>
                                                        </p>
                                                        <p className="text-[10.5px] text-slate-500 dark:text-gray-400 truncate">
                                                            Entry ${t.entry_price.toLocaleString()}
                                                            {t.exit_price ? ` → $${t.exit_price.toLocaleString()}` : ''} •{' '}
                                                            {new Date(t.timestamp).toLocaleString([], {
                                                                month: 'short',
                                                                day: 'numeric',
                                                                hour: '2-digit',
                                                                minute: '2-digit',
                                                            })}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <p
                                                        className={`text-xs font-black tabular-nums ${
                                                            isProfit
                                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                                : 'text-rose-600 dark:text-rose-400'
                                                        }`}
                                                    >
                                                        {formatCurrencyValue(t.pnl, true)}
                                                    </p>
                                                    {t.pnl_percent !== 0 && (
                                                        <p className="text-[10px] text-slate-500 dark:text-gray-400 tabular-nums">
                                                            {t.pnl_percent >= 0 ? '+' : ''}
                                                            {t.pnl_percent.toFixed(2)}%
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 p-5 text-center">
                                    <p className="text-xs font-mono text-slate-500 dark:text-gray-400">
                                        No bot executions recorded yet. Executed trades will stream into this ledger automatically.
                                    </p>
                                </div>
                            )
                        ) : activeMonitors.length > 0 ? (
                            <div className="space-y-2">
                                {activeMonitors.map((m) => (
                                    <div
                                        key={m.monitor_id}
                                        onClick={() => {
                                            if (m.symbol) setGlobalSymbol(m.symbol);
                                            goToView(AppView.MARKET);
                                        }}
                                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-cyan-500/25 hover:border-cyan-500/50 transition-colors cursor-pointer font-mono"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="text-xs font-black text-slate-900 dark:text-white">{m.symbol}</span>
                                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[9px] font-black uppercase">
                                                    {m.kind.replace(/_/g, ' ')}
                                                </span>
                                                {m.breakeven_activated && (
                                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-black uppercase">
                                                        BE Armed
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[10.5px] text-slate-500 dark:text-gray-400 mt-0.5">
                                                Entry ${m.entry_price.toLocaleString()}
                                                {m.trigger_price ? ` • SL $${m.trigger_price.toLocaleString()}` : ''}
                                                {m.tp_price ? ` • TP $${m.tp_price.toLocaleString()}` : ''}
                                            </p>
                                        </div>
                                        <ArrowUpRight className="w-4 h-4 text-cyan-500 shrink-0" />
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 p-5 text-center">
                                <p className="text-xs font-mono text-slate-500 dark:text-gray-400">
                                    No active Smart Chase / Trailing SL / OTOCO bracket guards running.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.MARKET)}
                                    className="mt-2 px-3 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-bold cursor-pointer"
                                >
                                    Open Live Market Terminal
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Risk & Quant Telemetry Card */}
                    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] space-y-3">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-rose-500/15 border border-rose-500/25 text-rose-600 dark:text-rose-400">
                                    <ShieldAlert className="w-4 h-4" />
                                </div>
                                <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                    Risk &amp; Quant Telemetry
                                </h2>
                            </div>
                            <span className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                                Verified Closed Trades
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/80 dark:border-white/10">
                                <p className="text-[10px] font-mono font-bold text-slate-500 dark:text-gray-400 uppercase">Sharpe Ratio</p>
                                <p className="text-lg font-mono font-black text-cyan-600 dark:text-cyan-300 mt-0.5 tabular-nums">
                                    {analyticsData?.sharpe_ratio?.toFixed(2) || '0.00'}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/80 dark:border-white/10">
                                <p className="text-[10px] font-mono font-bold text-slate-500 dark:text-gray-400 uppercase">Profit Factor</p>
                                <p className="text-lg font-mono font-black text-indigo-600 dark:text-indigo-300 mt-0.5 tabular-nums">
                                    {(dashboardData?.profit_factor || 0).toFixed(2)}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/80 dark:border-white/10">
                                <p className="text-[10px] font-mono font-bold text-slate-500 dark:text-gray-400 uppercase">Realized PnL</p>
                                <p
                                    className={`text-lg font-mono font-black mt-0.5 tabular-nums ${
                                        (analyticsData?.total_pnl || 0) >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                >
                                    {formatCurrencyValue(analyticsData?.total_pnl || 0, true)}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/80 dark:border-white/10">
                                <p className="text-[10px] font-mono font-bold text-slate-500 dark:text-gray-400 uppercase">Closed Trades</p>
                                <p className="text-lg font-mono font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                                    {analyticsData?.total_trades ?? 0}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/80 dark:border-white/10">
                                <p className="text-[10px] font-mono font-bold text-slate-500 dark:text-gray-400 uppercase">Avg Win</p>
                                <p className="text-lg font-mono font-black text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                                    {formatCurrencyValue(dashboardData?.avg_win || 0, true)}
                                </p>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/80 dark:border-white/10">
                                <p className="text-[10px] font-mono font-bold text-slate-500 dark:text-gray-400 uppercase">Avg Loss</p>
                                <p className="text-lg font-mono font-black text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                                    {dashboardData?.avg_loss ? `-${formatCurrencyValue(dashboardData.avg_loss)}` : '$0.00'}
                                </p>
                            </div>
                        </div>

                        <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-500/25">
                            <div className="flex justify-between items-center mb-1.5">
                                <span className="text-[11px] font-mono font-black text-rose-700 dark:text-rose-300 uppercase tracking-wider">
                                    Max Drawdown Guard
                                </span>
                                <span className="text-sm font-mono font-black text-rose-700 dark:text-rose-300 tabular-nums">
                                    {analyticsData?.max_drawdown?.toFixed(2) || '0.00'}%
                                </span>
                            </div>
                            <div className="w-full bg-rose-200/70 dark:bg-rose-950/60 h-1.5 rounded-full overflow-hidden">
                                <div
                                    className="bg-gradient-to-r from-amber-500 to-rose-500 h-full rounded-full transition-all duration-300"
                                    style={{ width: `${Math.min(analyticsData?.max_drawdown || 0, 100)}%` }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Recent Backtests (Real user backtests only — zero auto-seeded dummies) */}
                    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                        <div className="flex justify-between items-center mb-3">
                            <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                Recent Backtests
                            </h2>
                            <button
                                type="button"
                                onClick={() => goToView(AppView.BACKTESTER)}
                                className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                            >
                                <span>Open Backtester</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                        </div>

                        {recentBacktests.length > 0 ? (
                            <div className="space-y-2">
                                {recentBacktests.slice(0, 4).map((result) => (
                                    <div
                                        key={result.id}
                                        onClick={() => goToView(AppView.BACKTESTER)}
                                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/10 hover:border-indigo-500/40 transition-colors cursor-pointer"
                                    >
                                        <div className="min-w-0">
                                            <p className="font-bold text-sm text-slate-900 dark:text-white truncate">{result.strategy}</p>
                                            <p className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                                                {result.market} • {result.timeframe} • WR {result.win_rate}% • Sharpe {result.sharpe_ratio}
                                            </p>
                                        </div>
                                        <span
                                            className={`px-2 py-1 rounded-lg text-xs font-mono font-black shrink-0 tabular-nums ${
                                                result.profit_percent >= 0
                                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                            }`}
                                        >
                                            {result.profit_percent > 0 ? '+' : ''}
                                            {result.profit_percent}%
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 p-5 text-center">
                                <p className="text-xs font-mono text-slate-500 dark:text-gray-400">
                                    No backtests executed yet. Run your first historical simulation to benchmark strategy edge.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => goToView(AppView.BACKTESTER)}
                                    className="mt-2.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 text-xs font-mono font-bold cursor-pointer"
                                >
                                    Run Strategy Backtest
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Column (5/12): Quick Launch + Quotas & Activity */}
                <div className="lg:col-span-5 space-y-4">
                    {/* Quick Launch Command Grid */}
                    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-cyan-500/25 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                        <div className="flex items-center justify-between mb-3">
                            <div>
                                <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                    Quick Launch
                                </h2>
                                <p className="text-[11px] text-slate-500 dark:text-gray-400">
                                    Jump directly to any execution or research desk
                                </p>
                            </div>
                            <span className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/25 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold">
                                6 DESKS
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
                            {quickActions.map((act) => (
                                <button
                                    key={act.label}
                                    type="button"
                                    onClick={() => goToView(act.view)}
                                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200/80 dark:border-white/10 ${act.accent} transition-all cursor-pointer text-left group active:scale-[0.98]`}
                                >
                                    <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#0a101d] border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                        {act.icon}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{act.label}</p>
                                        <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400 truncate">{act.sub}</p>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* SaaS Quotas & Live Execution Notifications */}
                    <SaasQuotaAndActivityPanel quota={dashboardData?.quota} />
                </div>
            </div>

            {/* ── Row 5: Side-by-Side Market, Macro, System & Whale Intelligence Grid ── */}
            <div
                className={`grid grid-cols-1 md:grid-cols-2 ${
                    activeMarket === 'crypto' ? '2xl:grid-cols-4' : ''
                } gap-4 items-stretch`}
            >
                <MarketStatusWidget />
                {activeMarket === 'crypto' && <SystemHealthWidget />}
                <EconomicCalendarWidget limit={4} />
                {activeMarket === 'crypto' && <WhaleMovementWidget limit={4} />}
            </div>

            <SmartStopBotModal
                isOpen={Boolean(smartStopTarget)}
                botName={smartStopTarget?.bot.name || 'Trading Bot'}
                symbol={smartStopTarget?.liveState.symbol || smartStopTarget?.bot.market}
                isPaperTrading={smartStopTarget?.liveState.is_paper_trading ?? smartStopTarget?.bot.is_paper_trading}
                tradingMode={smartStopTarget?.liveState.trading_mode}
                position={smartStopTarget?.liveState.position}
                isSubmitting={isSmartStopping}
                onClose={() => !isSmartStopping && setSmartStopTarget(null)}
                onConfirmKeepPosition={async () => {
                    if (!smartStopTarget) return;
                    setIsSmartStopping(true);
                    try {
                        await executeUnifiedBotAction(smartStopTarget.bot, 'stop', {
                            liquidatePositions: false,
                            cancelExchangeOrders: false,
                        });
                        setSmartStopTarget(null);
                    } finally {
                        setIsSmartStopping(false);
                    }
                }}
                onConfirmClosePosition={async () => {
                    if (!smartStopTarget) return;
                    setIsSmartStopping(true);
                    try {
                        await executeUnifiedBotAction(smartStopTarget.bot, 'stop', {
                            liquidatePositions: true,
                            cancelExchangeOrders: true,
                        });
                        setSmartStopTarget(null);
                    } finally {
                        setIsSmartStopping(false);
                    }
                }}
            />
        </div>
    );
};

export default Dashboard;
