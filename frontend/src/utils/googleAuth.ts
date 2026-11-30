import { fetchSsoConfig, type SsoConfigResponse } from '@/services/auth';

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleAccountsOauth2 {
    initCodeClient: (config: {
        client_id: string;
        scope: string;
        ux_mode: 'popup' | 'redirect';
        select_account?: boolean;
        callback: (resp: { code?: string; error?: string; error_description?: string }) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
    }) => { requestCode: () => void };
}

declare global {
    interface Window {
        google?: {
            accounts?: {
                oauth2?: GoogleAccountsOauth2;
            };
        };
    }
}

let gisLoadPromise: Promise<void> | null = null;
let cachedSsoConfig: SsoConfigResponse | null = null;
let cachedSsoPromise: Promise<SsoConfigResponse> | null = null;

export class GoogleSsoError extends Error {
    code: 'NOT_CONFIGURED' | 'POPUP_CLOSED' | 'POPUP_BLOCKED' | 'SCRIPT_LOAD_FAILED' | 'AUTH_ERROR';

    constructor(
        code: GoogleSsoError['code'],
        message: string,
    ) {
        super(message);
        this.code = code;
    }
}

export const getGoogleSsoConfig = async (): Promise<SsoConfigResponse> => {
    const envClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();

    if (cachedSsoConfig?.google_client_id) {
        return cachedSsoConfig;
    }

    if (!cachedSsoPromise) {
        cachedSsoPromise = fetchSsoConfig()
            .then((cfg) => {
                const resolvedId = (cfg?.google_client_id || envClientId).trim();
                const merged: SsoConfigResponse = {
                    google_enabled: Boolean(resolvedId),
                    google_client_id: resolvedId,
                    google_code_flow_ready: cfg?.google_code_flow_ready,
                };
                if (merged.google_client_id) {
                    cachedSsoConfig = merged;
                }
                return merged;
            })
            .catch(() => ({
                google_enabled: Boolean(envClientId),
                google_client_id: envClientId,
            }))
            .finally(() => {
                cachedSsoPromise = null;
            });
    }

    return cachedSsoPromise;
};

export const preloadGoogleIdentityScript = (): Promise<void> => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return Promise.reject(new GoogleSsoError('SCRIPT_LOAD_FAILED', 'Browser environment required.'));
    }
    if (window.google?.accounts?.oauth2) {
        return Promise.resolve();
    }
    if (gisLoadPromise) {
        return gisLoadPromise;
    }

    gisLoadPromise = new Promise<void>((resolve, reject) => {
        const existing = document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`) as HTMLScriptElement | null;
        if (existing) {
            if (window.google?.accounts?.oauth2) {
                resolve();
                return;
            }
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener(
                'error',
                () => {
                    gisLoadPromise = null;
                    reject(new GoogleSsoError('SCRIPT_LOAD_FAILED', 'Failed to load Google Sign-In script.'));
                },
                { once: true },
            );
            return;
        }

        const script = document.createElement('script');
        script.src = GIS_SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        script.onload = () => resolve();
        script.onerror = () => {
            gisLoadPromise = null;
            reject(
                new GoogleSsoError(
                    'SCRIPT_LOAD_FAILED',
                    'Could not load Google Sign-In. Check your internet connection or ad blocker.',
                ),
            );
        };
        document.head.appendChild(script);
    });

    return gisLoadPromise;
};

export const requestGooglePopupCode = async (clientIdOverride?: string): Promise<string> => {
    let clientId = (clientIdOverride || '').trim();
    if (!clientId) {
        const cfg = await getGoogleSsoConfig();
        clientId = (cfg.google_client_id || '').trim();
    }

    if (!clientId) {
        throw new GoogleSsoError(
            'NOT_CONFIGURED',
            'Google SSO is not configured yet. Add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in backend .env.',
        );
    }

    await preloadGoogleIdentityScript();

    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
        throw new GoogleSsoError('SCRIPT_LOAD_FAILED', 'Google Identity Services failed to initialize.');
    }

    return new Promise<string>((resolve, reject) => {
        let settled = false;
        const client = oauth2.initCodeClient({
            client_id: clientId,
            scope: 'openid email profile',
            ux_mode: 'popup',
            select_account: true,
            callback: (resp) => {
                if (settled) return;
                settled = true;
                if (resp.error || !resp.code) {
                    reject(
                        new GoogleSsoError(
                            'AUTH_ERROR',
                            resp.error_description || resp.error || 'Google authorization was cancelled.',
                        ),
                    );
                    return;
                }
                resolve(resp.code);
            },
            error_callback: (err) => {
                if (settled) return;
                settled = true;
                if (err?.type === 'popup_closed') {
                    reject(new GoogleSsoError('POPUP_CLOSED', 'Google sign-in popup was closed before completing.'));
                } else if (err?.type === 'popup_failed_to_open') {
                    reject(
                        new GoogleSsoError(
                            'POPUP_BLOCKED',
                            'Popup was blocked by your browser. Please allow popups for this site and try again.',
                        ),
                    );
                } else {
                    reject(
                        new GoogleSsoError(
                            'AUTH_ERROR',
                            err?.message || 'Google sign-in popup encountered an error.',
                        ),
                    );
                }
            },
        });

        client.requestCode();
    });
};
