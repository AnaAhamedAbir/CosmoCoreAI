import React, { createContext, useState, useContext, useEffect, ReactNode, useCallback } from 'react';
import { fetchApiKeys, saveApiKey as apiSaveApiKey, deleteApiKey as apiDeleteApiKey } from '@/services/settings';
import { fetchCurrentUser } from '@/services/auth';
import { getStoredAccessToken } from '@/utils/authSession';
import { useToast } from './ToastContext';

// ✅ Updated Interface
export interface ApiKeyConfig {
    id?: number;
    name: string; // ✅ Custom name
    exchange: string; // ✅ Exchange identifier
    apiKey: string;
    secretKey: string;
    passphrase?: string;
    isEnabled: boolean;
    isSaved?: boolean;
}

export interface UserProfile {
    fullName: string;
    email: string;
    username: string;
    timezone: string;
    currency: string;
    is_pro?: boolean;
    plan_tier?: string;
    plan?: string;
    subscription_tier?: string;
    is_superuser?: boolean;
    is_email_verified?: boolean;
    is_2fa_enabled?: boolean;
    allowed_ips?: string[];
    is_ip_whitelist_enabled?: boolean;
    avatar_url?: string;
    auth_provider?: string;
}

export const canUseCustomPython = (user?: Partial<UserProfile> | null): boolean => {
    if (!user) return false;
    if (user.is_superuser || user.is_pro) return true;
    const tier = String(user.plan_tier ?? user.plan ?? user.subscription_tier ?? '')
        .trim()
        .toLowerCase();
    return tier === 'pro' || tier === 'enterprise';
};

interface SettingsContextType {
    apiKeys: ApiKeyConfig[]; // ✅ Array instead of Record
    loadUserData: () => Promise<void>; // Exposed for manual refresh
    saveApiKeyToBackend: (data: { exchange: string; name: string; apiKey: string; secretKey: string; passphrase?: string }) => Promise<boolean>;
    deleteApiKey: (id: number) => Promise<void>; // Placeholder for now
    isLoading: boolean;
    userProfile: UserProfile;
    updateUserProfile: (profile: Partial<UserProfile>) => void;
    is2faEnabled: boolean;
    set2faEnabled: (enabled: boolean) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

const USER_PREFS_STORAGE_KEY = 'cosmo_user_prefs_v1';

const readStoredUserPrefs = (): { timezone: string; currency: string } => {
    try {
        const raw = localStorage.getItem(USER_PREFS_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as { timezone?: string; currency?: string };
            return {
                timezone: parsed.timezone || 'UTC',
                currency: parsed.currency || 'USD',
            };
        }
    } catch {
        // ignore storage read error
    }
    return { timezone: 'UTC', currency: 'USD' };
};

export const SettingsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { showToast } = useToast();
    const [isLoading, setIsLoading] = useState(false);

    // ✅ State is now an Array
    const [apiKeys, setApiKeys] = useState<ApiKeyConfig[]>([]);

    const [userProfile, setUserProfile] = useState<UserProfile>(() => {
        const storedPrefs = readStoredUserPrefs();
        return {
            fullName: 'Loading...',
            email: '...',
            username: '...',
            timezone: storedPrefs.timezone,
            currency: storedPrefs.currency,
        };
    });

    const [is2faEnabled, set2faEnabled] = useState(false);

    const loadUserData = useCallback(async () => {
        const token = getStoredAccessToken();
        if (!token) return;

        try {
            const [keysFromDB, userData] = await Promise.all([
                fetchApiKeys().catch(() => []),
                fetchCurrentUser().catch(() => null)
            ]);

            // ✅ Map backend response to Frontend Interface
            if (keysFromDB && Array.isArray(keysFromDB)) {
                const mappedKeys: ApiKeyConfig[] = keysFromDB.map((k: any) => ({
                    id: k.id,
                    name: k.name || `${k.exchange} Account`, // Fallback
                    exchange: k.exchange,
                    apiKey: k.api_key,
                    secretKey: '••••••••', // Masked
                    isEnabled: k.is_enabled,
                    isSaved: true
                }));
                setApiKeys(mappedKeys);
            }

            if (userData) {
                const twoFaActive = Boolean(userData.is_2fa_enabled);
                const storedPrefs = readStoredUserPrefs();
                const resolvedTimezone = userData.timezone || storedPrefs.timezone || 'UTC';
                const resolvedCurrency = userData.currency || storedPrefs.currency || 'USD';
                try {
                    localStorage.setItem(
                        USER_PREFS_STORAGE_KEY,
                        JSON.stringify({ timezone: resolvedTimezone, currency: resolvedCurrency })
                    );
                } catch {
                    // ignore storage write error
                }
                set2faEnabled(twoFaActive);
                setUserProfile({
                    fullName: userData.full_name || 'Trader',
                    email: userData.email,
                    username: userData.email.split('@')[0],
                    timezone: resolvedTimezone,
                    currency: resolvedCurrency,
                    is_pro: Boolean(userData.is_pro),
                    plan_tier: userData.plan_tier || (userData.is_pro ? 'pro' : 'free'),
                    is_superuser: Boolean(userData.is_superuser),
                    is_email_verified: Boolean(userData.is_email_verified),
                    is_2fa_enabled: twoFaActive,
                    allowed_ips: userData.allowed_ips || [],
                    is_ip_whitelist_enabled: userData.is_ip_whitelist_enabled || false,
                    avatar_url: userData.avatar_url,
                    auth_provider: userData.auth_provider || 'local',
                });
            }

        } catch (error) {
            console.error("Error loading user data", error);
        }
    }, []);

    useEffect(() => {
        loadUserData();

        const handleRefresh = () => {
            void loadUserData();
        };
        const handleReset = () => {
            setApiKeys([]);
            set2faEnabled(false);
            setUserProfile({
                fullName: 'Loading...',
                email: '...',
                username: '...',
                timezone: 'UTC',
                currency: 'USD',
                is_pro: false,
                plan_tier: 'free',
                is_superuser: false,
                is_email_verified: false,
                is_2fa_enabled: false,
            });
        };

        window.addEventListener('app:settings-refresh', handleRefresh);
        window.addEventListener('app:settings-reset', handleReset);
        return () => {
            window.removeEventListener('app:settings-refresh', handleRefresh);
            window.removeEventListener('app:settings-reset', handleReset);
        };
    }, [loadUserData]);

    const saveApiKeyToBackend = async (data: { exchange: string; name: string; apiKey: string; secretKey: string; passphrase?: string }): Promise<boolean> => {
        if (!data.apiKey || !data.secretKey) {
            showToast('Please enter valid API and Secret keys', 'warning');
            return false;
        }

        setIsLoading(true);
        try {
            await apiSaveApiKey({
                exchange: data.exchange,
                name: data.name,
                api_key: data.apiKey,
                secret_key: data.secretKey,
                passphrase: data.passphrase
            });

            showToast(`${data.name} (${data.exchange}) connected successfully!`, 'success');
            await loadUserData(); // Refresh list
            return true;

        } catch (error: any) {
            console.error(error);
            const detail = error?.response?.data?.message || error?.response?.data?.detail || 'Failed to save API keys.';
            showToast(detail, 'error');
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    // ✅ Delete functionality implemented
    const deleteApiKey = async (id: number) => {
        if (!id) return;

        setIsLoading(true);
        try {
            await apiDeleteApiKey(id); // Call service
            // Update local state by filtering out deleted key
            setApiKeys(prev => prev.filter(k => k.id !== id));
            showToast('API Key deleted successfully', 'success');
        } catch (error) {
            console.error("Failed to delete API key", error);
            showToast('Failed to delete API key', 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const updateUserProfile = (updates: Partial<UserProfile>) => {
        setUserProfile(prev => {
            const next = { ...prev, ...updates };
            if (updates.timezone !== undefined || updates.currency !== undefined) {
                try {
                    localStorage.setItem(
                        USER_PREFS_STORAGE_KEY,
                        JSON.stringify({ timezone: next.timezone, currency: next.currency })
                    );
                } catch {
                    // ignore storage write error
                }
            }
            return next;
        });
    };

    return (
        <SettingsContext.Provider value={{
            apiKeys,
            loadUserData,
            saveApiKeyToBackend,
            deleteApiKey,
            isLoading,
            userProfile,
            updateUserProfile,
            is2faEnabled,
            set2faEnabled
        }}>
            {children}
        </SettingsContext.Provider>
    );
};

export const useSettings = (): SettingsContextType => {
    const context = useContext(SettingsContext);
    if (context === undefined) {
        throw new Error('useSettings must be used within a SettingsProvider');
    }
    return context;
};
