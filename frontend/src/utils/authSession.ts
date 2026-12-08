/**
 * Centralized Production Auth Session & Single-Flight Token Refresh Manager
 * =========================================================================
 * Guarantees that Axios (`apiClient`), intercepted `window.fetch`, WebSocket
 * helpers (`wsAuth`), and notification streams all coordinate through ONE
 * single-flight refresh lock and consistent storage rules:
 *
 * 1. Prevents refresh storms (thundering herd) when access tokens expire
 *    during high-frequency WallHunter / Manual Trade polling.
 * 2. Proactively refreshes tokens before expiry (plus periodic keep-alive &
 *    wake-from-sleep sync) so active orders/polls avoid hitting HTTP 401.
 * 3. Immune to client device clock skew: NEVER logs out locally based on
 *    client `Date.now()`; only authoritative server 401/400 rejections trigger
 *    `app:logout`, and a minimum proactive refresh gap prevents skew loops.
 * 4. NEVER logs the user out on transient errors (429 rate-limit, 5xx,
 *    network blips, timeouts, rolling restarts).
 * 5. Eliminates `sessionStorage` vs `localStorage` stale-token shadowing.
 */

export type RefreshStatus = 'ok' | 'auth_failed' | 'transient_error';

export interface RefreshResult {
  status: RefreshStatus;
  accessToken?: string;
  httpStatus?: number;
  error?: unknown;
}

const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'refreshToken';
const AUTH_SYNC_CHANNEL = 'cosmo_auth_token_sync_v1';
const REFRESH_ENDPOINT = '/api/v1/auth/refresh-token';
const HEARTBEAT_ENDPOINT = '/api/v1/auth/heartbeat';
const LOGOUT_ENDPOINT = '/api/v1/auth/logout';
const REFRESH_TIMEOUT_MS = 15000;
const PROACTIVE_REFRESH_SKEW_SEC = 90;
const KEEPALIVE_REFRESH_SKEW_SEC = 180;
const KEEPALIVE_CHECK_INTERVAL_MS = 60000;
const HEARTBEAT_INTERVAL_MS = 45000;
const MIN_HEARTBEAT_GAP_MS = 15000;
const MIN_PROACTIVE_REFRESH_GAP_MS = 120000; // Prevents proactive loop even if client clock is skewed
const TRANSIENT_COOLDOWN_MS = 4000;
const LOGOUT_DEBOUNCE_MS = 1500;

type TokenUpdateListener = (accessToken: string | null) => void;

const tokenListeners = new Set<TokenUpdateListener>();
let nativeFetchImpl: typeof fetch | null = null;
let inflightRefresh: Promise<RefreshResult> | null = null;
let transientCooldownUntil = 0;
let lastRefreshSucceededAt = 0;
let lastHeartbeatSentAt = 0;
let lastLogoutDispatchAt = 0;
let serverClockOffsetMs = 0; // serverNowMs - clientNowMs
let broadcastChannel: BroadcastChannel | null = null;

function getNativeFetch(): typeof fetch {
  if (nativeFetchImpl) return nativeFetchImpl;
  return window.fetch.bind(window);
}

/**
 * Must be called BEFORE `window.fetch` is wrapped by any interceptor so token
 * refresh requests bypass wrappers and never recurse.
 */
export function registerNativeFetch(fetchFn: typeof fetch): void {
  if (!nativeFetchImpl) {
    nativeFetchImpl = fetchFn;
  }
}

export function subscribeAccessTokenUpdates(listener: TokenUpdateListener): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

function notifyTokenListeners(accessToken: string | null): void {
  tokenListeners.forEach((listener) => {
    try {
      listener(accessToken);
    } catch {
      // Never allow listener errors to disrupt auth flow
    }
  });
}

function updateServerClockOffsetFromResponse(res: Response): void {
  try {
    const dateHdr = res.headers?.get?.('Date');
    if (!dateHdr) return;
    const serverMs = Date.parse(dateHdr);
    if (Number.isFinite(serverMs)) {
      serverClockOffsetMs = serverMs - Date.now();
    }
  } catch {
    // ignore invalid Date header
  }
}

function getEstimatedServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

function getAuthBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      broadcastChannel.onmessage = (event: MessageEvent) => {
        const msg = event.data as {
          type?: string;
          accessToken?: string;
          refreshToken?: string;
          persist?: boolean;
        } | null;
        if (!msg || msg.type !== 'token_refreshed' || !msg.accessToken) return;
        // Sync refreshed token into this tab if this tab holds a matching session
        try {
          const currentRefresh = getStoredRefreshToken();
          if (!currentRefresh) return;
          if (msg.refreshToken && msg.refreshToken !== currentRefresh) return;
          writeTokensToActiveStorage(msg.accessToken, msg.refreshToken, false);
          lastRefreshSucceededAt = Date.now();
          transientCooldownUntil = 0;
        } catch {
          // ignore storage errors
        }
      };
    } catch {
      broadcastChannel = null;
    }
  }
  return broadcastChannel;
}

// Initialize cross-tab token refresh listener lazily in browser environments
if (typeof window !== 'undefined') {
  getAuthBroadcastChannel();
}

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const sessionAccess = sessionStorage.getItem(ACCESS_TOKEN_KEY);
    const localAccess = localStorage.getItem(ACCESS_TOKEN_KEY);
    const hasSessionRefresh = Boolean(sessionStorage.getItem(REFRESH_TOKEN_KEY));
    const hasLocalRefresh = Boolean(localStorage.getItem(REFRESH_TOKEN_KEY));

    // Prevent stale sessionStorage accessToken from shadowing a valid localStorage session
    if (!hasSessionRefresh && hasLocalRefresh && localAccess) {
      if (sessionAccess && sessionAccess !== localAccess) {
        sessionStorage.removeItem(ACCESS_TOKEN_KEY);
      }
      return localAccess;
    }
    return sessionAccess || localAccess;
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(REFRESH_TOKEN_KEY) || localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Store freshly issued auth tokens cleanly after explicit Login / Signup.
 * Clears the opposite storage so stale tokens from previous sessions can never shadow new ones.
 */
export function storeAuthTokens(
  accessToken: string,
  refreshToken: string | null | undefined,
  persist: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    const target = persist ? localStorage : sessionStorage;
    const other = persist ? sessionStorage : localStorage;

    other.removeItem(ACCESS_TOKEN_KEY);
    other.removeItem(REFRESH_TOKEN_KEY);

    target.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) {
      target.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
  } catch {
    // ignore storage quota/privacy errors
  }
  transientCooldownUntil = 0;
  lastRefreshSucceededAt = Date.now();
  notifyTokenListeners(accessToken);
}

/**
 * Hydrate a newly opened tab's `sessionStorage` from another tab's `session-sync-data`
 * without touching `localStorage` (preserves any persistent session safely).
 */
export function syncTabSessionTokens(
  accessToken: string,
  refreshToken: string | null | undefined
): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) {
      sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
  } catch {
    // ignore storage errors
  }
  transientCooldownUntil = 0;
  notifyTokenListeners(accessToken);
}

function writeTokensToActiveStorage(
  accessToken: string,
  refreshToken?: string,
  broadcast: boolean = true
): void {
  if (typeof window === 'undefined') return;
  const hasSessionRefresh = Boolean(sessionStorage.getItem(REFRESH_TOKEN_KEY));
  const hasLocalRefresh = Boolean(localStorage.getItem(REFRESH_TOKEN_KEY));
  const useSession = hasSessionRefresh || !hasLocalRefresh;

  try {
    if (useSession) {
      sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
      if (refreshToken) {
        sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      }
    } else {
      localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
      if (refreshToken) {
        localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      }
      // Guarantee no stale sessionStorage accessToken shadows localStorage
      sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }

  notifyTokenListeners(accessToken);

  if (broadcast) {
    try {
      getAuthBroadcastChannel()?.postMessage({
        type: 'token_refreshed',
        accessToken,
        refreshToken: refreshToken || getStoredRefreshToken() || undefined,
        persist: !useSession,
      });
    } catch {
      // ignore broadcast errors
    }
  }
}

export function clearAuthTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
  lastRefreshSucceededAt = 0;
  lastHeartbeatSentAt = 0;
  notifyTokenListeners(null);
}

/**
 * Notify the backend immediately on explicit user logout so presence switches
 * to Offline without waiting for the heartbeat TTL to expire.
 */
export function notifyServerLogout(accessToken?: string | null): void {
  if (typeof window === 'undefined') return;
  const token = accessToken || getStoredAccessToken();
  if (!token) return;
  try {
    void getNativeFetch()(LOGOUT_ENDPOINT, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ access_token: token }),
    }).catch(() => {
      // Best-effort presence cleanup; never block client logout
    });
  } catch {
    // ignore network errors during logout
  }
}

async function sendPresenceHeartbeat(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const now = Date.now();
  if (!force && now - lastHeartbeatSentAt < MIN_HEARTBEAT_GAP_MS) {
    return;
  }

  const token = (await getValidAccessToken(KEEPALIVE_REFRESH_SKEW_SEC)) || getStoredAccessToken();
  if (!token) return;

  lastHeartbeatSentAt = now;
  try {
    await getNativeFetch()(HEARTBEAT_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    });
  } catch {
    // Ignore transient network errors; next heartbeat tick will retry
  }
}

export function isJwtExpired(token: string, skewSeconds = 15): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= getEstimatedServerNowMs() + skewSeconds * 1000;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await getNativeFetch()(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function performRefreshNetworkCall(refreshToken: string): Promise<RefreshResult> {
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(
        REFRESH_ENDPOINT,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ refresh_token: refreshToken }),
        },
        REFRESH_TIMEOUT_MS
      );

      updateServerClockOffsetFromResponse(res);

      if (res.ok) {
        const data = (await res.json()) as {
          access_token?: string;
          refresh_token?: string;
        };
        if (data?.access_token) {
          writeTokensToActiveStorage(data.access_token, data.refresh_token, true);
          lastRefreshSucceededAt = Date.now();
          transientCooldownUntil = 0;
          return { status: 'ok', accessToken: data.access_token, httpStatus: res.status };
        }
        return { status: 'transient_error', httpStatus: res.status };
      }

      // Genuine auth rejection from backend: refresh token is invalid, expired, or account inactive
      if (res.status === 401 || res.status === 400) {
        return { status: 'auth_failed', httpStatus: res.status };
      }

      // Rate limited — NEVER log the user out; respect Retry-After / short cooldown
      if (res.status === 429) {
        const retryAfterSec = Number(res.headers.get('Retry-After'));
        const cooldownMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 15000)
            : 5000;
        transientCooldownUntil = Date.now() + cooldownMs;
        return { status: 'transient_error', httpStatus: 429 };
      }

      // Rolling deployment / proxy restart / maintenance mode — NEVER log the user out
      if (res.status === 502 || res.status === 504) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('app:version-updating'));
        }
        transientCooldownUntil = Date.now() + TRANSIENT_COOLDOWN_MS;
        return { status: 'transient_error', httpStatus: res.status };
      }

      if (res.status === 503) {
        try {
          const body = await res.clone().json();
          if (body?.maintenance_mode && typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('app:maintenance', {
                detail: { message: body?.detail || 'Scheduled maintenance in progress.' },
              })
            );
          }
        } catch {
          // ignore non-JSON 503 body
        }
        transientCooldownUntil = Date.now() + TRANSIENT_COOLDOWN_MS;
        return { status: 'transient_error', httpStatus: 503 };
      }

      // Other 5xx or unexpected transient server status
      if (attempt === 0 && res.status >= 500) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      transientCooldownUntil = Date.now() + TRANSIENT_COOLDOWN_MS;
      return { status: 'transient_error', httpStatus: res.status };
    } catch (err) {
      // Transient network error, DNS blip, WiFi switch, or timeout — retry once briefly, NEVER logout
      if (attempt === 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      transientCooldownUntil = Date.now() + TRANSIENT_COOLDOWN_MS;
      return { status: 'transient_error', error: err };
    }
  }

  transientCooldownUntil = Date.now() + TRANSIENT_COOLDOWN_MS;
  return { status: 'transient_error' };
}

/**
 * Single-flight token refresh shared across Axios, fetch, and WebSockets.
 *
 * @param failedAccessToken The exact access token that triggered a 401 (if reactive).
 *   If storage already contains a newer valid token, returns it immediately without
 *   making another network call.
 */
export async function refreshAccessTokenSingleFlight(
  failedAccessToken?: string | null
): Promise<RefreshResult> {
  // Fast-path: another request or tab already refreshed the token
  const currentAccess = getStoredAccessToken();
  if (
    currentAccess &&
    failedAccessToken &&
    currentAccess !== failedAccessToken &&
    (!isJwtExpired(currentAccess, 15) || Date.now() - lastRefreshSucceededAt < MIN_PROACTIVE_REFRESH_GAP_MS)
  ) {
    return { status: 'ok', accessToken: currentAccess };
  }

  if (inflightRefresh) {
    return inflightRefresh;
  }

  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) {
    return { status: 'auth_failed' };
  }

  // NOTE: Do NOT locally reject refreshToken based on client `Date.now()` —
  // device clock skew would falsely log out valid sessions. Let the server decide.

  // Respect transient cooldown (e.g., during 429 / 502 / offline blip) to avoid retry storms
  if (Date.now() < transientCooldownUntil) {
    return { status: 'transient_error' };
  }

  inflightRefresh = performRefreshNetworkCall(refreshToken).finally(() => {
    inflightRefresh = null;
  });

  return inflightRefresh;
}

/**
 * Returns a valid access token, proactively refreshing via the shared single-flight
 * lock when the token is within `skewSeconds` (default 90s) of expiring.
 *
 * Guarded by `MIN_PROACTIVE_REFRESH_GAP_MS` so client clock skew can NEVER cause a
 * proactive refresh loop. Reactive 401 handlers still bypass this guard if needed.
 */
export async function getValidAccessToken(
  skewSeconds: number = PROACTIVE_REFRESH_SKEW_SEC
): Promise<string | null> {
  const token = getStoredAccessToken();
  if (!token) return null;

  if (!isJwtExpired(token, skewSeconds)) {
    return token;
  }

  // Anti-clock-skew guard: if we already refreshed within the last 2 minutes,
  // trust the newly minted token instead of hammering /refresh-token proactively.
  if (lastRefreshSucceededAt > 0 && Date.now() - lastRefreshSucceededAt < MIN_PROACTIVE_REFRESH_GAP_MS) {
    return token;
  }

  const result = await refreshAccessTokenSingleFlight(token);
  if (result.status === 'ok' && result.accessToken) {
    return result.accessToken;
  }

  if (result.status === 'auth_failed') {
    // Only force logout if the server rejected the refresh token AND the access token is expired
    if (isJwtExpired(token, 0)) {
      triggerSessionExpiredLogout(token);
      return null;
    }
    return token;
  }

  // Transient error: keep current token so callers fail gracefully without logout
  return token;
}

/**
 * Safely clears tokens and dispatches `app:logout` ONLY after confirming that
 * another concurrent flow hasn't already installed a fresh valid token.
 */
export function triggerSessionExpiredLogout(failedAccessToken?: string | null): void {
  if (typeof window === 'undefined') return;

  const latestAccess = getStoredAccessToken();
  if (
    latestAccess &&
    failedAccessToken &&
    latestAccess !== failedAccessToken &&
    (!isJwtExpired(latestAccess, 15) || Date.now() - lastRefreshSucceededAt < MIN_PROACTIVE_REFRESH_GAP_MS)
  ) {
    // A newer valid token was already written by a parallel tab/re-login — do NOT log out!
    return;
  }

  const now = Date.now();
  if (now - lastLogoutDispatchAt < LOGOUT_DEBOUNCE_MS) {
    return;
  }
  lastLogoutDispatchAt = now;

  clearAuthTokens();
  window.dispatchEvent(new CustomEvent('app:logout'));
}

/**
 * Starts a lightweight background keep-alive loop while authenticated:
 * - Periodically refreshes tokens 3 minutes before expiry (even on WS-only sessions)
 * - Refreshes immediately when the tab wakes from sleep (`visibilitychange`) or
 *   reconnects after a network drop (`online`), BEFORE WallHunter polling storms fire.
 */
export function startSessionKeepAlive(): () => void {
  if (typeof window === 'undefined') return () => {};

  const checkAndRefresh = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (!getStoredAccessToken() || !getStoredRefreshToken()) return;
    void getValidAccessToken(KEEPALIVE_REFRESH_SKEW_SEC);
  };

  const timer = window.setInterval(checkAndRefresh, KEEPALIVE_CHECK_INTERVAL_MS);
  const heartbeatTimer = window.setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void sendPresenceHeartbeat(false);
  }, HEARTBEAT_INTERVAL_MS);

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && !document.hidden) {
      checkAndRefresh();
      void sendPresenceHeartbeat(false);
    }
  };
  const onOnline = () => {
    checkAndRefresh();
    void sendPresenceHeartbeat(false);
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('online', onOnline);

  // Immediate check & presence beat when entering dashboard / resuming tab
  checkAndRefresh();
  void sendPresenceHeartbeat(true);

  return () => {
    window.clearInterval(timer);
    window.clearInterval(heartbeatTimer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('online', onOnline);
  };
}
