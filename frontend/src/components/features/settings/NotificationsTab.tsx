import React, { useEffect, useState } from 'react';
import {
    Activity,
    BarChart2,
    Bell,
    Bot,
    Clock,
    Cpu,
    DollarSign,
    Flame,
    Monitor,
    Newspaper,
    Radio,
    Send,
    Sparkles,
    Target,
    Volume2,
    Wrench,
} from 'lucide-react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { notificationService, type NotificationSettings } from '@/services/notification';
import { systemNotificationService } from '@/services/systemNotificationService';
import {
    SYS_NOTIF_PREFS_EVENT,
    SYS_NOTIF_PREFS_STORAGE_KEY,
} from '@/hooks/useSystemNotifications';
import type { SysNotifPreferences } from '@/types/systemNotification';
import TelegramConnectionPanel from './TelegramConnectionPanel';
import { SETTINGS_INPUT_CLASS, SettingsSectionCard, SettingsToggle } from './SettingsPrimitives';

interface NotificationsTabProps {
    notificationSettings: NotificationSettings;
    setNotificationSettings: React.Dispatch<React.SetStateAction<NotificationSettings>>;
}

const formatUtcSessionWindow = (startUtcHour: number, endUtcHour: number, timezone: string): string => {
    try {
        const now = new Date();
        const fmt = new Intl.DateTimeFormat('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
            timeZone: timezone || 'UTC',
        });
        const startRef = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), startUtcHour, 0, 0));
        const endRef = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), endUtcHour, 0, 0));
        const tzLabel = timezone === 'Asia/Dhaka' ? 'BDT' : timezone || 'UTC';
        return `${fmt.format(startRef)}–${fmt.format(endRef)} (${tzLabel})`;
    } catch {
        return `${String(startUtcHour).padStart(2, '0')}:00–${String(endUtcHour).padStart(2, '0')}:00 UTC`;
    }
};

const NotificationsTab: React.FC<NotificationsTabProps> = ({
    notificationSettings,
    setNotificationSettings,
}) => {
    const { showToast } = useToast();
    const { userProfile } = useSettings();

    const [isSavingNotifications, setIsSavingNotifications] = useState(false);
    const [isSavingSysNotifPrefs, setIsSavingSysNotifPrefs] = useState(false);

    const [sysNotifPrefs, setSysNotifPrefs] = useState<SysNotifPreferences>(() => {
        try {
            const raw = localStorage.getItem(SYS_NOTIF_PREFS_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as Partial<SysNotifPreferences>;
                return {
                    soundEnabled: parsed.soundEnabled ?? true,
                    toastEnabled: parsed.toastEnabled ?? true,
                    desktopPushEnabled: parsed.desktopPushEnabled ?? false,
                    muteLowImpactNews: parsed.muteLowImpactNews ?? false,
                };
            }
        } catch {
            // ignore storage read error
        }
        return {
            soundEnabled: true,
            toastEnabled: true,
            desktopPushEnabled: false,
            muteLowImpactNews: false,
        };
    });

    useEffect(() => {
        systemNotificationService
            .getPreferences()
            .then((data) => {
                if (data) {
                    const merged: SysNotifPreferences = {
                        soundEnabled: data.soundEnabled ?? true,
                        toastEnabled: data.toastEnabled ?? true,
                        desktopPushEnabled: data.desktopPushEnabled ?? false,
                        muteLowImpactNews: data.muteLowImpactNews ?? false,
                    };
                    setSysNotifPrefs(merged);
                    try {
                        localStorage.setItem(SYS_NOTIF_PREFS_STORAGE_KEY, JSON.stringify(merged));
                    } catch {
                        // ignore storage quota error
                    }
                }
            })
            .catch(() => {
                // Keep local preferences if endpoint fails
            });

        const handlePrefsSync = (e: Event) => {
            const custom = e as CustomEvent<SysNotifPreferences>;
            if (custom.detail) {
                setSysNotifPrefs(custom.detail);
            }
        };
        window.addEventListener(SYS_NOTIF_PREFS_EVENT, handlePrefsSync);
        return () => window.removeEventListener(SYS_NOTIF_PREFS_EVENT, handlePrefsSync);
    }, []);

    const handleSaveNotification = async () => {
        setIsSavingNotifications(true);
        try {
            await notificationService.updateSettings(notificationSettings);
            showToast('Notification settings saved!', 'success');
        } catch {
            showToast('Failed to save settings.', 'error');
        } finally {
            setIsSavingNotifications(false);
        }
    };

    const handleToggleSetting = async (key: keyof NotificationSettings, checked: boolean) => {
        const prev = notificationSettings;
        const next = { ...notificationSettings, [key]: checked };
        setNotificationSettings(next);

        setIsSavingNotifications(true);
        try {
            await notificationService.updateSettings(next);
        } catch {
            showToast('Failed to save setting.', 'error');
            setNotificationSettings(prev);
        } finally {
            setIsSavingNotifications(false);
        }
    };

    const handleToggleSysNotifPref = async (key: keyof SysNotifPreferences, checked: boolean) => {
        if (
            key === 'desktopPushEnabled' &&
            checked &&
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'default'
        ) {
            try {
                await window.Notification?.requestPermission?.();
            } catch {
                // ignore permission prompt errors
            }
        }

        const previous = sysNotifPrefs;
        const next: SysNotifPreferences = { ...sysNotifPrefs, [key]: checked };
        setSysNotifPrefs(next);

        try {
            localStorage.setItem(SYS_NOTIF_PREFS_STORAGE_KEY, JSON.stringify(next));
            window.dispatchEvent(new CustomEvent<SysNotifPreferences>(SYS_NOTIF_PREFS_EVENT, { detail: next }));
        } catch {
            // ignore storage errors
        }

        setIsSavingSysNotifPrefs(true);
        try {
            const saved = await systemNotificationService.updatePreferences(next);
            if (saved) {
                setSysNotifPrefs(saved);
                localStorage.setItem(SYS_NOTIF_PREFS_STORAGE_KEY, JSON.stringify(saved));
            }
            showToast('In-app SYS NOTIFY preferences updated', 'success');
        } catch {
            setSysNotifPrefs(previous);
            showToast('Failed to update SYS NOTIFY preferences.', 'error');
        } finally {
            setIsSavingSysNotifPrefs(false);
        }
    };

    const sessionWindows = [
        { key: 'notify_sydney' as const, label: 'Sydney', code: 'AU', startUtcHour: 22, endUtcHour: 7 },
        { key: 'notify_tokyo' as const, label: 'Tokyo', code: 'JP', startUtcHour: 0, endUtcHour: 9 },
        { key: 'notify_london' as const, label: 'London', code: 'UK', startUtcHour: 8, endUtcHour: 17 },
        { key: 'notify_new_york' as const, label: 'New York', code: 'US', startUtcHour: 13, endUtcHour: 22 },
    ];

    const alertCategories = [
        {
            heading: 'Trading & Execution',
            items: [
                {
                    key: 'alert_manual_trade' as const,
                    label: 'Manual Trade Alerts',
                    desc: 'Trade fired, TP & SL execution pings',
                    icon: <Target className="w-4 h-4 text-emerald-500" />,
                },
                {
                    key: 'alert_session_start' as const,
                    label: 'Session Open Ping',
                    desc: 'Alert when major liquidity opens',
                    icon: <Bell className="w-4 h-4 text-cyan-500" />,
                },
                {
                    key: 'alert_overlap' as const,
                    label: 'Overlap Window',
                    desc: 'High-volume London + NY overlap',
                    icon: <Flame className="w-4 h-4 text-amber-500" />,
                },
                {
                    key: 'alert_price_data' as const,
                    label: 'Price Telemetry',
                    desc: 'Include live BTC price in session pings',
                    icon: <DollarSign className="w-4 h-4 text-indigo-500" />,
                },
            ],
        },
        {
            heading: 'AI & Portfolio Intelligence',
            items: [
                {
                    key: 'alert_market_news' as const,
                    label: 'Sentiment AI News',
                    desc: 'Breaking macro & crypto sentiment news',
                    icon: <Newspaper className="w-4 h-4 text-sky-500" />,
                },
                {
                    key: 'alert_weekly_summary' as const,
                    label: 'Weekly Digest',
                    desc: 'Performance summary every Monday',
                    icon: <BarChart2 className="w-4 h-4 text-violet-500" />,
                },
            ],
        },
        {
            heading: userProfile.is_superuser ? 'System & Bot Telemetry' : 'Bot Telemetry',
            items: [
                ...(userProfile.is_superuser
                    ? [
                          {
                              key: 'alert_server_errors' as const,
                              label: 'Server Error Alerts',
                              desc: 'Critical platform & container warnings (Admin)',
                              icon: <Wrench className="w-4 h-4 text-rose-500" />,
                          },
                          {
                              key: 'broadcast_live_logs' as const,
                              label: 'Live Container Logs',
                              desc: 'Stream runtime infrastructure logs (Admin)',
                              icon: <Radio className="w-4 h-4 text-cyan-500" />,
                          },
                      ]
                    : []),
                {
                    key: 'alert_active_config_dump' as const,
                    label: 'Startup Config Dump',
                    desc: 'Include active bot params on boot',
                    icon: <Cpu className="w-4 h-4 text-slate-400" />,
                },
            ],
        },
    ];

    const sysNotifItems = [
        {
            key: 'soundEnabled' as const,
            label: 'Sound Chime',
            desc: 'Synthesized chime on incoming alerts',
            icon: <Volume2 className="w-4 h-4 text-cyan-500" />,
        },
        {
            key: 'toastEnabled' as const,
            label: 'Live Floating Toasts',
            desc: 'Real-time WebSocket toast popups',
            icon: <Sparkles className="w-4 h-4 text-indigo-500" />,
        },
        {
            key: 'desktopPushEnabled' as const,
            label: 'Desktop Browser Push',
            desc: 'Native OS alerts when tab is hidden',
            icon: <Monitor className="w-4 h-4 text-emerald-500" />,
        },
        {
            key: 'muteLowImpactNews' as const,
            label: 'Filter Low-Impact News',
            desc: 'Only notify high-impact sentiment events',
            icon: <Newspaper className="w-4 h-4 text-amber-500" />,
        },
    ];

    return (
        <div className="space-y-6">
            {/* 1. Telegram Channel Setup */}
            <SettingsSectionCard
                title="Telegram Alert Routing"
                subtitle="Connect your Telegram bot to receive instant trade, session, and system pings."
                icon={<Send className="w-5 h-5" />}
                actions={
                    <div className="flex items-center gap-2.5">
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            {notificationSettings.is_enabled ? 'Alerts Active' : 'Paused'}
                        </span>
                        <SettingsToggle
                            checked={notificationSettings.is_enabled}
                            onChange={(checked) => void handleToggleSetting('is_enabled', checked)}
                            ariaLabel="Master Telegram Alerts Toggle"
                            accent="cyan"
                        />
                    </div>
                }
            >
                <div className="space-y-6">
                    <TelegramConnectionPanel
                        settings={notificationSettings}
                        onChange={(updates) => setNotificationSettings((p) => ({ ...p, ...updates }))}
                        inputBaseClasses={SETTINGS_INPUT_CLASS}
                    />

                    {/* 2. Trading Session Windows */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-cyan-500" />
                                Trading Session Windows
                            </h3>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                Displayed in {userProfile.timezone || 'UTC'}
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {sessionWindows.map(({ key, label, code, startUtcHour, endUtcHour }) => {
                                const enabled = Boolean(notificationSettings[key]);
                                return (
                                    <div
                                        key={key}
                                        className={`p-3.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                                            enabled
                                                ? 'border-cyan-500/45 bg-cyan-500/[0.07]'
                                                : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]'
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300">
                                                    {code}
                                                </span>
                                                <span className="text-sm font-bold text-slate-900 dark:text-white">
                                                    {label}
                                                </span>
                                            </div>
                                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1 truncate">
                                                {formatUtcSessionWindow(startUtcHour, endUtcHour, userProfile.timezone)}
                                            </div>
                                        </div>

                                        <SettingsToggle
                                            checked={enabled}
                                            onChange={(checked) => void handleToggleSetting(key, checked)}
                                            ariaLabel={`Toggle ${label} session alert`}
                                            accent="cyan"
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* 3. Categorized Alert Types */}
                    <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-white/10">
                        {alertCategories.map((cat) => (
                            <div key={cat.heading} className="space-y-2.5">
                                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    {cat.heading}
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {cat.items.map(({ key, label, desc, icon }) => {
                                        const enabled = Boolean(notificationSettings[key]);
                                        return (
                                            <div
                                                key={key}
                                                className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all ${
                                                    enabled
                                                        ? 'border-cyan-500/35 bg-cyan-500/[0.05]'
                                                        : 'border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02]'
                                                }`}
                                            >
                                                <div className="flex items-start gap-3 min-w-0">
                                                    <div className="p-2 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 shrink-0">
                                                        {icon}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                                                            {label}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                            {desc}
                                                        </div>
                                                    </div>
                                                </div>

                                                <SettingsToggle
                                                    checked={enabled}
                                                    onChange={(checked) => void handleToggleSetting(key, checked)}
                                                    ariaLabel={`Toggle ${label}`}
                                                    accent="indigo"
                                                />
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-white/10">
                        <Button variant="primary" onClick={handleSaveNotification} disabled={isSavingNotifications}>
                            <span className="flex items-center gap-1.5 text-xs">
                                <Bot className="w-3.5 h-3.5" />
                                {isSavingNotifications ? 'Saving...' : 'Save Telegram Config'}
                            </span>
                        </Button>
                    </div>
                </div>
            </SettingsSectionCard>

            {/* 4. In-App SYS NOTIFY Preferences */}
            <SettingsSectionCard
                title="In-App SYS NOTIFY Preferences"
                subtitle="Control real-time WebSocket chimes, floating popups, desktop push, and news filtering."
                icon={<Activity className="w-5 h-5" />}
                actions={
                    isSavingSysNotifPrefs ? (
                        <span className="text-xs text-cyan-500 font-mono">Syncing...</span>
                    ) : undefined
                }
            >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {sysNotifItems.map(({ key, label, desc, icon }) => {
                        const enabled = sysNotifPrefs[key];
                        return (
                            <div
                                key={key}
                                className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all ${
                                    enabled
                                        ? 'border-cyan-500/45 bg-cyan-500/[0.07]'
                                        : 'border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02]'
                                }`}
                            >
                                <div className="flex items-start gap-3 min-w-0">
                                    <div className="p-2 rounded-lg bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 shrink-0">
                                        {icon}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-900 dark:text-white">{label}</div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            {desc}
                                        </div>
                                    </div>
                                </div>
                                <SettingsToggle
                                    checked={enabled}
                                    onChange={(checked) => void handleToggleSysNotifPref(key, checked)}
                                    ariaLabel={`Toggle ${label}`}
                                    accent="cyan"
                                />
                            </div>
                        );
                    })}
                </div>
            </SettingsSectionCard>
        </div>
    );
};

export default NotificationsTab;
