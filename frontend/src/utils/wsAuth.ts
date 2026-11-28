/**
 * Authenticated WebSocket URL & Token Refresh Helpers
 * ===================================================
 * Delegates token lookup and single-flight refresh to `@/utils/authSession`
 * so HTTP requests and WebSocket streams coordinate on one shared refresh lock.
 */

import {
  getStoredAccessToken,
  getValidAccessToken,
  isJwtExpired,
} from '@/utils/authSession';

export { getStoredAccessToken, getValidAccessToken, isJwtExpired };

export function appendWsToken(url: string, token: string | null): string {
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}

export async function buildAuthenticatedWsUrl(
  pathOrUrl: string,
  baseOverride?: string
): Promise<string | null> {
  const token = await getValidAccessToken();
  if (!token) return null;

  if (pathOrUrl.startsWith('ws://') || pathOrUrl.startsWith('wss://')) {
    return appendWsToken(pathOrUrl, token);
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const base = (baseOverride || `${protocol}//${window.location.host}`).replace(/\/+$/, '');
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return appendWsToken(`${base}${normalizedPath}`, token);
}
