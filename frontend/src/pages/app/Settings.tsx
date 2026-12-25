import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, CreditCard, Database, Key, Palette, Shield, ShieldAlert, User } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { fetchExchangeBalance, type ExchangeBalanceResult } from '@/services/settings';
import { notificationService, type NotificationSettings } from '@/services/notification';
import { getPathFromView } from '@/utils/routeUtils';
import { AppView } from '@/types';

import SettingsHeader from '@/components/features/settings/SettingsHeader';
import ProfileTab from '@/components/features/settings/ProfileTab';
import PlanUsagePanel from '@/components/features/settings/PlanUsagePanel';
import SecurityTab from '@/components/features/settings/SecurityTab';
import AccountRiskGuardPanel from '@/components/features/settings/AccountRiskGuardPanel';
import ApiKeysTab from '@/components/features/settings/ApiKeysTab';
import NotificationsTab from '@/components/features/settings/NotificationsTab';
import AppearanceTab from '@/components/features/settings/AppearanceTab';
import DataManagementTab from '@/components/features/settings/DataManagementTab';
import MobileSettingsShell from '@/components/features/settings/MobileSettingsShell';

interface TabItem {
    id: string;
    label: string;
    shortLabel?: string;
    hint: string;
    icon: React.ReactNode;
}

const DEFAULT_NOTIF_SETTINGS: NotificationSettings = {
    user_id: 0,
    telegram_bot_token: '',
    telegram_chat_id: '',
    is_enabled: false,
    use_master_bot: false,
    notify_sydney: true,
    notify_tokyo: true,
    notify_london: true,
    notify_new_york: true,
    alert_session_start: true,
    alert_price_data: true,
    alert_overlap: true,
    alert_weekly_summary: true,
    alert_server_errors: true,
    broadcast_live_logs: true,
    alert_market_news: true,
    alert_active_config_dump: true,
    alert_manual_trade: true,
};

const Settings: React.FC<{ initialSection?: string | null }> = ({ initialSection }) => {
    const navigate = useNavigate();
    const deviceProfile = useDeviceProfile();
    const isPhoneMobileUI = deviceProfile.isPhoneMobileUI;

    const { userProfile, apiKeys, is2faEnabled } = useSettings();

    const [activeTab, setActiveTab] = useState(initialSection || 'profile');
    const [exchangeBalances, setExchangeBalances] = useState<ExchangeBalanceResult[]>([]);
    const [isFetchingBalances, setIsFetchingBalances] = useState(false);
    const [notificationSettings, setNotificationSettings] =
        useState<NotificationSettings>(DEFAULT_NOTIF_SETTINGS);

    const TABS: TabItem[] = [
        {
            id: 'profile',
            label: 'Profile',
            shortLabel: 'Profile',
            hint: 'Identity & timezone',
            icon: <User className="w-4 h-4" />,
        },
        {
            id: 'billing',
            label: 'Billing & Plan',
            shortLabel: 'Billing',
            hint: 'Quotas & invoices',
            icon: <CreditCard className="w-4 h-4" />,
        },
        {
            id: 'security',
            label: 'Security',
            shortLabel: 'Security',
            hint: '2FA & IP firewall',
            icon: <Shield className="w-4 h-4" />,
        },
        {
            id: 'risk-guard',
            label: 'Risk Guard',
            shortLabel: 'Risk Guard',
            hint: 'Daily max-loss kill-switch',
            icon: <ShieldAlert className="w-4 h-4" />,
        },
        {
            id: 'api-keys',
            label: 'API Keys',
            shortLabel: 'API Keys',
            hint: 'Exchange vault',
            icon: <Key className="w-4 h-4" />,
        },
        {
            id: 'notifications',
            label: 'Notifications',
            shortLabel: 'Alerts',
            hint: 'Telegram & alerts',
            icon: <Bell className="w-4 h-4" />,
        },
        {
            id: 'appearance',
            label: 'Appearance',
            shortLabel: 'Theme',
            hint: 'Theme & display fit',
            icon: <Palette className="w-4 h-4" />,
        },
        ...(userProfile.is_superuser
            ? [
                  {
                      id: 'data',
                      label: 'Data Management',
                      shortLabel: 'Data',
                      hint: 'Parquet archival',
                      icon: <Database className="w-4 h-4" />,
                  },
              ]
            : []),
    ];

    useEffect(() => {
        if (!initialSection) return;
        const allowedIds = new Set(TABS.map((t) => t.id));
        if (allowedIds.has(initialSection)) {
            setActiveTab(initialSection);
        } else {
            setActiveTab('profile');
        }
    }, [initialSection, userProfile.is_superuser]);

    const handleTabSelect = (tabId: string) => {
        setActiveTab(tabId);
        const basePath = getPathFromView(AppView.SETTINGS);
        navigate(`${basePath}/${tabId}`, { replace: false });
    };

    const loadExchangeBalances = useCallback(async () => {
        setIsFetchingBalances(true);
        try {
            const data = await fetchExchangeBalance();
            setExchangeBalances(data);
        } catch {
            // Silently ignore — user may not have keys yet
        } finally {
            setIsFetchingBalances(false);
        }
    }, []);

    useEffect(() => {
        void loadExchangeBalances();
    }, [loadExchangeBalances, apiKeys]);

    useEffect(() => {
        notificationService
            .getSettings()
            .then((data) => {
                if (data) {
                    setNotificationSettings({
                        user_id: data.user_id,
                        telegram_bot_token: data.telegram_bot_token || '',
                        telegram_chat_id: data.telegram_chat_id || '',
                        is_enabled: data.is_enabled,
                        use_master_bot: data.use_master_bot || false,
                        notify_sydney: data.notify_sydney ?? true,
                        notify_tokyo: data.notify_tokyo ?? true,
                        notify_london: data.notify_london ?? true,
                        notify_new_york: data.notify_new_york ?? true,
                        alert_session_start: data.alert_session_start ?? true,
                        alert_price_data: data.alert_price_data ?? true,
                        alert_overlap: data.alert_overlap ?? true,
                        alert_weekly_summary: data.alert_weekly_summary ?? true,
                        alert_server_errors: data.alert_server_errors ?? true,
                        broadcast_live_logs: data.broadcast_live_logs ?? true,
                        alert_market_news: data.alert_market_news ?? true,
                        alert_active_config_dump: data.alert_active_config_dump ?? true,
                        alert_manual_trade: data.alert_manual_trade ?? true,
                    });
                }
            })
            .catch(console.error);
    }, []);

    const telegramConnected = notificationSettings.use_master_bot
        ? Boolean(notificationSettings.telegram_chat_id)
        : Boolean(notificationSettings.telegram_bot_token && notificationSettings.telegram_chat_id);

    const activeSectionContent = (
        <>
            {activeTab === 'profile' && <ProfileTab />}
            {activeTab === 'billing' && <PlanUsagePanel />}
            {activeTab === 'security' && <SecurityTab />}
            {activeTab === 'risk-guard' && <AccountRiskGuardPanel mode="full" />}
            {activeTab === 'api-keys' && (
                <ApiKeysTab
                    exchangeBalances={exchangeBalances}
                    isFetchingBalances={isFetchingBalances}
                    onRefreshBalances={loadExchangeBalances}
                />
            )}
            {activeTab === 'notifications' && (
                <NotificationsTab
                    notificationSettings={notificationSettings}
                    setNotificationSettings={setNotificationSettings}
                />
            )}
            {activeTab === 'appearance' && <AppearanceTab />}
            {activeTab === 'data' && userProfile.is_superuser && <DataManagementTab />}
        </>
    );

    if (isPhoneMobileUI) {
        return (
            <MobileSettingsShell
                tabs={TABS}
                activeTab={activeTab}
                onSelectTab={handleTabSelect}
                userProfile={userProfile}
                is2faEnabled={is2faEnabled}
                connectedKeysCount={apiKeys.length}
                exchangeBalances={exchangeBalances}
                telegramConnected={telegramConnected}
            >
                {activeSectionContent}
            </MobileSettingsShell>
        );
    }

    return (
        <div className="w-full max-w-6xl mx-auto space-y-6 pb-8 animate-fade-in-slide-up">
            {/* Top Workspace Command Header */}
            <SettingsHeader
                userProfile={userProfile}
                is2faEnabled={is2faEnabled}
                connectedKeysCount={apiKeys.length}
                exchangeBalances={exchangeBalances}
                telegramConnected={telegramConnected}
                onNavigateTab={handleTabSelect}
            />

            {/* Main 2-Column Workspace */}
            <div className={`flex flex-col md:flex-row ${isPhoneMobileUI ? 'gap-4' : 'gap-6'}`}>
                {/* Sidebar / Tabs */}
                <aside className="w-full md:w-64 shrink-0">
                    <div
                        className={`rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 overflow-hidden shadow-sm dark:shadow-[0_10px_30px_rgba(0,0,0,0.4)] ${
                            isPhoneMobileUI ? '' : 'sticky top-4'
                        }`}
                    >
                        <div className={`${isPhoneMobileUI ? 'px-3.5 py-2.5' : 'px-4 py-3.5'} border-b border-slate-200 dark:border-white/10`}>
                            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Workspace Settings
                            </h2>
                        </div>

                        <nav
                            className={
                                isPhoneMobileUI
                                    ? 'flex flex-row overflow-x-auto hide-scrollbar p-2 gap-1.5'
                                    : 'flex flex-col p-2 space-y-1'
                            }
                        >
                            {TABS.map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => handleTabSelect(tab.id)}
                                        className={`group flex items-center ${
                                            isPhoneMobileUI
                                                ? 'gap-2 px-3 py-2 text-xs whitespace-nowrap shrink-0'
                                                : 'gap-3 px-3.5 py-2.5 text-left'
                                        } rounded-xl transition-all cursor-pointer ${
                                            isActive
                                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35 shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400 border border-transparent hover:bg-slate-100/80 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-white'
                                        }`}
                                    >
                                        <span
                                            className={`shrink-0 transition-colors ${
                                                isActive
                                                    ? 'text-cyan-600 dark:text-cyan-400'
                                                    : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200'
                                            }`}
                                        >
                                            {tab.icon}
                                        </span>
                                        <div className="min-w-0">
                                            <div className="text-sm font-semibold leading-tight">{tab.label}</div>
                                            {!isPhoneMobileUI && (
                                                <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                                                    {tab.hint}
                                                </div>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </nav>
                    </div>
                </aside>

                {/* Content Area */}
                <main className="flex-1 min-w-0">
                    <AnimatePresence mode="wait">
                        <motion.div
                            key={activeTab}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.16, ease: 'easeOut' }}
                        >
                            {activeSectionContent}
                        </motion.div>
                    </AnimatePresence>
                </main>
            </div>
        </div>
    );
};

export default Settings;
