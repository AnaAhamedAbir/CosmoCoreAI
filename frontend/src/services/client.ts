import axios, { InternalAxiosRequestConfig } from 'axios';
import {
    getStoredAccessToken,
    getValidAccessToken,
    refreshAccessTokenSingleFlight,
    registerNativeFetch,
    subscribeAccessTokenUpdates,
    triggerSessionExpiredLogout,
} from '@/utils/authSession';

interface RetriableRequestConfig extends InternalAxiosRequestConfig {
    _retry?: boolean;
    _sentAccessToken?: string | null;
}

// ✅ FIX: Use relative path (via Vite Proxy)
const apiClient = axios.create({
    baseURL: '/api/v1',
    headers: { 'Content-Type': 'application/json' },
});

subscribeAccessTokenUpdates((nextToken) => {
    if (nextToken) {
        apiClient.defaults.headers.common['Authorization'] = `Bearer ${nextToken}`;
    } else {
        delete apiClient.defaults.headers.common['Authorization'];
    }
});

const PUBLIC_AUTH_PATHS = (url?: string): boolean => {
    if (!url) return false;
    return (
        url.includes('/auth/login') ||
        url.includes('/auth/google') ||
        url.includes('/auth/sso-config') ||
        url.includes('/auth/register') ||
        url.includes('/auth/verify-email') ||
        url.includes('/auth/resend-verification') ||
        url.includes('/auth/forgot-password') ||
        url.includes('/auth/reset-password') ||
        url.includes('/auth/refresh-token')
    );
};

let fetchInterceptorInstalled = false;

export const installAuthenticatedFetchInterceptor = (): void => {
    if (fetchInterceptorInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
        return;
    }
    fetchInterceptorInstalled = true;
    const nativeFetch = window.fetch.bind(window);
    registerNativeFetch(nativeFetch);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const isInternalApi =
            rawUrl.startsWith('/api/') ||
            rawUrl.startsWith(`${window.location.origin}/api/`);

        if (!isInternalApi || PUBLIC_AUTH_PATHS(rawUrl)) {
            return nativeFetch(input, init);
        }

        // Proactively refresh near-expiry token via the shared single-flight lock
        const token = (await getValidAccessToken()) || getStoredAccessToken();
        const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
        const existingAuth = headers.get('Authorization');
        const callerToken = existingAuth?.replace(/^Bearer\s+/i, '').trim() || null;

        if (token) {
            if (!existingAuth || (callerToken && callerToken !== token)) {
                headers.set('Authorization', `Bearer ${token}`);
            }
        }
        const sentToken = headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim() || token;

        let res = await nativeFetch(input, { ...init, headers });

        if (res.status === 401) {
            const refreshResult = await refreshAccessTokenSingleFlight(sentToken);
            if (refreshResult.status === 'ok' && refreshResult.accessToken) {
                headers.set('Authorization', `Bearer ${refreshResult.accessToken}`);
                res = await nativeFetch(input, { ...init, headers });
            } else if (refreshResult.status === 'auth_failed') {
                triggerSessionExpiredLogout(sentToken);
            }
            // On 'transient_error' (429, 5xx, network blip), NEVER log out — return original 401
        }

        if (res.status === 503) {
            try {
                const clone = res.clone();
                const data = await clone.json();
                if (data?.maintenance_mode) {
                    window.dispatchEvent(
                        new CustomEvent('app:maintenance', {
                            detail: { message: data?.detail || 'Scheduled maintenance in progress.' },
                        })
                    );
                }
            } catch {
                // ignore non-JSON 503 body
            }
        }

        return res;
    };
};

installAuthenticatedFetchInterceptor();

const setRequestAuthHeader = (config: RetriableRequestConfig, token: string): void => {
    const bearer = `Bearer ${token}`;
    if (config.headers && typeof (config.headers as any).set === 'function') {
        (config.headers as any).set('Authorization', bearer);
    } else {
        config.headers = config.headers || ({} as any);
        (config.headers as any)['Authorization'] = bearer;
    }
    config._sentAccessToken = token;
};

apiClient.interceptors.request.use(
    async (config) => {
        const reqConfig = config as RetriableRequestConfig;
        if (!PUBLIC_AUTH_PATHS(reqConfig.url)) {
            if (reqConfig._retry && reqConfig._sentAccessToken) {
                setRequestAuthHeader(reqConfig, reqConfig._sentAccessToken);
            } else {
                const token = (await getValidAccessToken()) || getStoredAccessToken();
                if (token) {
                    setRequestAuthHeader(reqConfig, token);
                }
            }
        }
        return reqConfig;
    },
    (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config as RetriableRequestConfig | undefined;

        if (error.response?.status === 502 || error.response?.status === 504) {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('app:version-updating'));
            }
            return Promise.reject(error);
        }

        if (error.response?.status === 503 && error.response?.data?.maintenance_mode) {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(
                    new CustomEvent('app:maintenance', {
                        detail: { message: error.response?.data?.detail || 'Scheduled maintenance in progress.' },
                    })
                );
            }
            return Promise.reject(error);
        }

        if (
            error.response?.status === 401 &&
            originalRequest &&
            !originalRequest._retry &&
            !PUBLIC_AUTH_PATHS(originalRequest.url)
        ) {
            originalRequest._retry = true;

            const sentToken =
                originalRequest._sentAccessToken ??
                (typeof originalRequest.headers?.Authorization === 'string'
                    ? originalRequest.headers.Authorization.replace(/^Bearer\s+/i, '')
                    : null);

            const refreshResult = await refreshAccessTokenSingleFlight(sentToken);

            if (refreshResult.status === 'ok' && refreshResult.accessToken) {
                setRequestAuthHeader(originalRequest, refreshResult.accessToken);
                return apiClient(originalRequest);
            }

            if (refreshResult.status === 'auth_failed') {
                console.warn('Session expired — refresh token rejected by server.');
                triggerSessionExpiredLogout(sentToken);
                return Promise.reject(refreshResult.error || error);
            }

            // Transient failure (429 rate-limit, 5xx, network jitter, timeout):
            // Keep user logged in so active live trading sessions are NEVER interrupted.
            console.warn(
                'Transient token refresh failure (session preserved):',
                refreshResult.httpStatus ?? refreshResult.error
            );
            return Promise.reject(error);
        }

        return Promise.reject(error);
    }
);

export default apiClient;
