import React, { useState, useEffect } from 'react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { notificationService, NotificationSettings } from '@/services/notification';
import { Bot, Link as LinkIcon, Settings as SettingsIcon, Unlink, ExternalLink, CheckCircle2, BellRing } from 'lucide-react';
import { SettingsConfirmModal } from './SettingsPrimitives';

interface Props {
    settings: NotificationSettings;
    onChange: (settings: Partial<NotificationSettings>) => void;
    inputBaseClasses: string;
}

const TelegramConnectionPanel: React.FC<Props> = ({ settings, onChange, inputBaseClasses }) => {
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const [mode, setMode] = useState<'quick' | 'advanced'>(
        settings.use_master_bot === false && settings.telegram_bot_token ? 'advanced' : 'quick'
    );
    const [hasSyncedInitialMode, setHasSyncedInitialMode] = useState(false);

    useEffect(() => {
        if (!hasSyncedInitialMode && settings.user_id > 0) {
            setMode(settings.use_master_bot === false && settings.telegram_bot_token ? 'advanced' : 'quick');
            setHasSyncedInitialMode(true);
        }
    }, [hasSyncedInitialMode, settings.user_id, settings.use_master_bot, settings.telegram_bot_token]);
    const [isTesting, setIsTesting] = useState(false);
    const [isDisconnecting, setIsDisconnecting] = useState(false);
    const [connectLink, setConnectLink] = useState<string | null>(null);
    const [isLoadingLink, setIsLoadingLink] = useState(false);
    const [isDisconnectModalOpen, setIsDisconnectModalOpen] = useState(false);

    const refreshConnectLink = async () => {
        setIsLoadingLink(true);
        try {
            const data = await notificationService.getTelegramConnectLink();
            setConnectLink(data.link);
        } catch (err: any) {
            console.error("Failed to load connect link", err);
            if (err.response?.status === 400) {
                setMode('advanced');
            }
        } finally {
            setIsLoadingLink(false);
        }
    };

    useEffect(() => {
        if (mode === 'quick' && !connectLink) {
            void refreshConnectLink();
        }
    }, [mode, connectLink]);

    const handleTestNotification = async () => {
        setIsTesting(true);
        try {
            await notificationService.sendTestNotification(
                settings.telegram_bot_token || '',
                settings.telegram_chat_id || '',
                settings.use_master_bot || false
            );
            showToast('Test message sent successfully!', 'success');
        } catch (e: any) {
            showToast(`Test failed: ${e.response?.data?.detail || e.message}`, 'error');
        } finally {
            setIsTesting(false);
        }
    };

    const handleDisconnect = async () => {
        setIsDisconnecting(true);
        try {
            await notificationService.disconnectTelegram();
            onChange({
                telegram_chat_id: '',
                telegram_bot_token: '',
                use_master_bot: false,
                is_enabled: false,
            });
            setIsDisconnectModalOpen(false);
            setConnectLink(null);
            showToast('Telegram disconnected successfully!', 'success');
        } catch (e: any) {
            showToast(`Failed to disconnect: ${e.response?.data?.detail || e.message}`, 'error');
        } finally {
            setIsDisconnecting(false);
        }
    };

    const isConnected = settings.use_master_bot ? Boolean(settings.telegram_chat_id) : Boolean(settings.telegram_bot_token && settings.telegram_chat_id);

    return (
        <div className="bg-slate-50/70 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden">
            <div className="flex border-b border-slate-200 dark:border-white/10">
                <button
                    type="button"
                    onClick={() => {
                        setMode('quick');
                        onChange({ use_master_bot: true });
                    }}
                    className={`flex-1 ${isPhoneMobileUI ? 'py-2.5 px-2 text-[11px]' : 'py-3 px-4 text-xs sm:text-sm'} font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                        mode === 'quick'
                            ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-b-2 border-cyan-500'
                            : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-white/5'
                    }`}
                >
                    <LinkIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="truncate">{isPhoneMobileUI ? 'Quick Connect' : 'Quick Connect (Recommended)'}</span>
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setMode('advanced');
                        onChange({ use_master_bot: false });
                    }}
                    className={`flex-1 ${isPhoneMobileUI ? 'py-2.5 px-2 text-[11px]' : 'py-3 px-4 text-xs sm:text-sm'} font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                        mode === 'advanced'
                            ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-b-2 border-cyan-500'
                            : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-white/5'
                    }`}
                >
                    <SettingsIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="truncate">{isPhoneMobileUI ? 'Custom Bot' : 'Custom Bot (Advanced)'}</span>
                </button>
            </div>

            <div className={isPhoneMobileUI ? 'p-3.5' : 'p-6'}>
                {mode === 'quick' ? (
                    <div className={`flex flex-col items-center justify-center text-center ${isPhoneMobileUI ? 'space-y-3 py-2' : 'space-y-4 py-4'}`}>
                        <div className={`${isPhoneMobileUI ? 'w-12 h-12' : 'w-16 h-16 mb-2'} bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center text-blue-500`}>
                            <Bot className={isPhoneMobileUI ? 'w-6 h-6' : 'w-8 h-8'} />
                        </div>
                        <h3 className={`${isPhoneMobileUI ? 'text-base' : 'text-lg'} font-bold text-slate-900 dark:text-white`}>Connect with Telegram</h3>
                        <p className={`${isPhoneMobileUI ? 'text-xs' : 'text-sm'} text-gray-500 max-w-md mx-auto`}>
                            Receive real-time alerts directly in your Telegram. Click the button below, then press "Start" in the Telegram app to automatically connect your account.
                        </p>
                        
                        {settings.telegram_chat_id ? (
                            <div className="w-full max-w-md mx-auto bg-green-500/10 border border-green-500/20 rounded-2xl p-3.5 text-left shadow-sm">
                                <div className={`flex ${isPhoneMobileUI ? 'flex-col gap-2.5' : 'items-center justify-between gap-3'}`}>
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-9 h-9 rounded-xl bg-green-500/20 text-green-400 flex items-center justify-center shrink-0">
                                            <CheckCircle2 className="w-5 h-5" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-bold text-green-400">Telegram Connected</span>
                                                <span className="relative flex h-2 w-2">
                                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                                                </span>
                                            </div>
                                            <p className="text-xs text-gray-400 font-mono truncate mt-0.5">
                                                Chat ID: <span className="text-slate-200 font-semibold">{settings.telegram_chat_id}</span>
                                            </p>
                                        </div>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="danger"
                                        onClick={() => setIsDisconnectModalOpen(true)}
                                        disabled={isDisconnecting || isTesting}
                                        className="!px-3 !py-1.5 text-xs flex items-center gap-1.5 !bg-red-500/15 hover:!bg-red-500/25 !text-red-400 !border !border-red-500/30 !rounded-lg shrink-0"
                                        title="Disconnect Telegram Account"
                                    >
                                        <Unlink className="w-3.5 h-3.5" />
                                        {isDisconnecting ? 'Disconnecting...' : 'Disconnect'}
                                    </Button>
                                </div>
                            </div>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-center gap-3 mt-4">
                            {!settings.telegram_chat_id ? (
                                <a
                                    href={connectLink || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`inline-flex items-center justify-center px-5 py-2.5 bg-[#2AABEE] hover:bg-[#229ED9] text-white rounded-xl font-medium transition-colors shadow-sm ${isLoadingLink ? 'opacity-50 cursor-not-allowed' : ''}`}
                                    onClick={(e) => {
                                        if (isLoadingLink || !connectLink) {
                                            e.preventDefault();
                                            return;
                                        }
                                        // Token is single-use: rotate a fresh link after opening Telegram
                                        window.setTimeout(() => {
                                            setConnectLink(null);
                                        }, 1500);
                                    }}
                                >
                                    {isLoadingLink ? 'Loading...' : 'Connect Telegram'}
                                </a>
                            ) : (
                                <>
                                    <Button
                                        type="button"
                                        variant="secondary" 
                                        onClick={handleTestNotification} 
                                        disabled={isTesting || isDisconnecting}
                                        className="text-xs py-2 px-4"
                                    >
                                        <span className="flex items-center gap-1.5">
                                            <BellRing className="w-3.5 h-3.5" />
                                            {isTesting ? 'Sending...' : 'Test Alert'}
                                        </span>
                                    </Button>
                                    <a
                                        href={connectLink || '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/5 hover:bg-gray-100 dark:hover:bg-white/10 text-gray-700 dark:text-slate-300 rounded-md text-xs font-medium transition-colors ${isLoadingLink ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        onClick={(e) => {
                                            if (isLoadingLink || !connectLink) {
                                                e.preventDefault();
                                                return;
                                            }
                                            window.setTimeout(() => {
                                                setConnectLink(null);
                                            }, 1500);
                                        }}
                                        title="Reconnect with another Telegram account"
                                    >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        Reconnect Account
                                    </a>
                                </>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Bot Token</label>
                                <input
                                    type="password"
                                    value={settings.telegram_bot_token || ''}
                                    onChange={(e) => onChange({ telegram_bot_token: e.target.value })}
                                    placeholder="123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
                                    className={inputBaseClasses}
                                />
                                <p className="text-xs text-gray-400 mt-1">Get this from @BotFather on Telegram.</p>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Chat ID</label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={settings.telegram_chat_id || ''}
                                        onChange={(e) => onChange({ telegram_chat_id: e.target.value })}
                                        placeholder="123456789"
                                        className={inputBaseClasses}
                                    />
                                    <Button 
                                        variant="secondary" 
                                        onClick={handleTestNotification} 
                                        disabled={isTesting || !settings.telegram_bot_token || !settings.telegram_chat_id}
                                    >
                                        {isTesting ? 'Sending...' : 'Test'}
                                    </Button>
                                </div>
                                <p className="text-xs text-gray-400 mt-1">Send a message to your bot to find your Chat ID.</p>
                            </div>
                        </div>

                        {(settings.telegram_bot_token || settings.telegram_chat_id) && (
                            <div className="flex items-center justify-between pt-4 border-t border-gray-100 dark:border-[#1A1A1A]">
                                <span className="text-xs text-gray-400">
                                    Currently configured with custom Telegram Bot.
                                </span>
                                <Button
                                    type="button"
                                    variant="danger"
                                    onClick={() => setIsDisconnectModalOpen(true)}
                                    disabled={isDisconnecting || isTesting}
                                    className="!px-3 !py-1.5 text-xs flex items-center gap-1.5 !bg-red-500/15 hover:!bg-red-500/25 !text-red-400 !border !border-red-500/30 !rounded-lg"
                                >
                                    <Unlink className="w-3.5 h-3.5" />
                                    {isDisconnecting ? 'Disconnecting...' : 'Disconnect / Clear Bot'}
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <SettingsConfirmModal
                isOpen={isDisconnectModalOpen}
                title="Disconnect Telegram Bot"
                description="Are you sure you want to disconnect Telegram notifications? You will stop receiving real-time trade, session, and server alerts on Telegram."
                confirmLabel="Disconnect"
                variant="danger"
                isBusy={isDisconnecting}
                onConfirm={handleDisconnect}
                onCancel={() => setIsDisconnectModalOpen(false)}
            />
        </div>
    );
};

export default TelegramConnectionPanel;
