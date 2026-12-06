import { ApiError, setUnauthorizedHandler } from './client';
import { accountApi, authApi } from './auth';
import { tr } from '../i18n';
import { readStore, writeStore } from '../lib/storage';
import type { AuthStatus } from '../types';

/**
 * Session upkeep. The access ticket lives 15 minutes; on 401 not_authenticated the request is repeated once after a
 * refresh. Only one refresh runs at a time in this tab (single flight) and, where the browser offers Web Locks, across
 * tabs. Without Web Locks (plain http on a LAN address is not a secure context) a timestamp in storage keeps tabs
 * from refreshing right after each other, and the server's 409 refresh_superseded (parallel refresh within 5 s)
 * simply means "somebody else just did it": repeat the original request.
 *
 * Only a 401 from the refresh itself means the session is gone. A network error, 429 or 5xx during the refresh keeps
 * the user where they are: refreshSession() then throws a specific ApiError (code session_refresh_failed) that the
 * failed action reports, and the next request tries again.
 */
const LAST_KEY = 'par-session-refreshed-at';
const RECENT_MS = 3000;
/** Identifies this tab across reloads (sessionStorage), so a reload never mistakes its own refresh for another tab's. */
function tabId(): string {
  try {
    let id = window.sessionStorage.getItem('par-tab-id');
    if (!id) {
      id = Math.random().toString(36).slice(2);
      window.sessionStorage.setItem('par-tab-id', id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2);
  }
}
const TAB_ID = tabId();

let inflight: Promise<boolean> | null = null;
const lostListeners = new Set<() => void>();
const refreshedListeners = new Set<(status: AuthStatus) => void>();

/** Called when the session cannot be renewed; the app then shows the login and keeps the current URL. */
export function onSessionLost(cb: () => void): () => void {
  lostListeners.add(cb);
  return () => lostListeners.delete(cb);
}

export function onSessionRefreshed(cb: (status: AuthStatus) => void): () => void {
  refreshedListeners.add(cb);
  return () => refreshedListeners.delete(cb);
}

async function doRefresh(): Promise<boolean> {
  // Another tab renewed the session a moment ago (shared cookies): use that one instead of rotating again.
  const [tab, at] = (readStore(LAST_KEY) ?? '').split(':');
  if (tab && tab !== TAB_ID && Date.now() - Number(at) < RECENT_MS) return true;
  try {
    const status = await authApi.refresh();
    writeStore(LAST_KEY, `${TAB_ID}:${Date.now()}`);
    verifiedAt = Date.now();
    for (const l of refreshedListeners) l(status);
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.code === 'refresh_superseded') return true;
    if (err instanceof ApiError && err.status === 401) return false;
    throw err;
  }
}

/** Wraps a transient refresh failure so the notice says what failed and keeps the original code and details. */
function refreshFailure(err: unknown): ApiError {
  if (err instanceof ApiError) {
    return new ApiError({
      status: err.status,
      code: 'session_refresh_failed',
      message: `${tr().errors.sessionRefreshFailed} ${err.displayMessage}`,
      errorId: err.errorId,
      details: [`POST /api/auth/refresh: ${err.status || 'no response'} ${err.code}`, err.details].filter(Boolean).join('\n'),
      retryAfterSeconds: err.retryAfterSeconds,
      params: err.params,
    });
  }
  const text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return new ApiError({ status: 0, code: 'session_refresh_failed', message: tr().errors.sessionRefreshFailed, details: text });
}

/**
 * Renews the session. Resolves true when a fresh one exists and false when the server refused (401: session gone).
 * Rejects with an ApiError when the refresh could not be done for another reason (offline, 429, 5xx).
 */
export function refreshSession(): Promise<boolean> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks) {
        return await navigator.locks.request('par-session-refresh', doRefresh);
      }
      return await doRefresh();
    } catch (err) {
      throw refreshFailure(err);
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** The refresh whose failure was already announced, so parallel 401s that share one refresh announce it once. */
let announcedLoss: Promise<boolean> | null = null;

export function installSessionHandler(): void {
  setUnauthorizedHandler(async () => {
    const attempt = refreshSession();
    const ok = await attempt;
    if (!ok && announcedLoss !== attempt) {
      announcedLoss = attempt;
      for (const l of lostListeners) l();
    }
    return ok;
  });
}

const FRESH_MS = 30_000;
let verifiedAt = 0;
let probing: Promise<void> | null = null;

/**
 * Makes sure the access ticket is valid right now. Things the browser loads on its own (posters, the manual) carry no
 * retry logic, so callers use this first: it makes one cheap authenticated request, which runs the shared silent
 * refresh when the ticket has expired. Throws the ApiError when that is not possible. A recent success is reused for
 * 30 seconds; pass 0 to force a check.
 */
export function ensureSession(maxAgeMs = FRESH_MS): Promise<void> {
  if (Date.now() - verifiedAt < maxAgeMs) return Promise.resolve();
  probing ??= accountApi
    .get()
    .then(() => {
      verifiedAt = Date.now();
    })
    .finally(() => {
      probing = null;
    });
  return probing;
}
