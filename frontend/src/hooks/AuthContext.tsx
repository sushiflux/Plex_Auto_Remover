import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, setObligationHandler } from '../api/client';
import { accountApi, authApi } from '../api/auth';
import { installSessionHandler, onSessionLost, onSessionRefreshed, refreshSession } from '../api/session';
import { readStore, removeStore, writeStore } from '../lib/storage';
import { useNotices } from './useNotices';
import { useLang } from './usePrefs';
import type { AuthStatus, AuthUser, Lang, Theme } from '../types';

export type AuthPhase = 'loading' | 'fatal' | 'setup' | 'login' | 'twofactor' | 'change-password' | 'setup-2fa' | 'ready';

interface AuthValue {
  phase: AuthPhase;
  status: AuthStatus | null;
  user: AuthUser | null;
  isAdmin: boolean;
  /** The failed status request of the first load, shown as a full-page status screen. */
  fatal: ApiError | null;
  retry: () => void;
  /** Leaves the code step (expired or cancelled) and shows the password form again. */
  cancelTwoFactor: () => void;
  setStatus: (status: AuthStatus) => void;
  refreshStatus: () => Promise<void>;
  login: (userName: string, password: string) => Promise<void>;
  login2fa: (body: { code: string } | { recoveryCode: string }) => Promise<void>;
  setup: (setupCode: string, userName: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Saves language and/or theme: applied at once, stored on the account when signed in. */
  savePreferences: (prefs: { language?: Lang; theme?: Theme }) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/**
 * The server keeps the "password was right, code still missing" state in a cookie that /api/auth/status never sees,
 * so a reload would show the password form again. A short-lived marker (5 minutes, like the cookie) keeps the code step.
 */
const PENDING_KEY = 'par-2fa-pending';
const PENDING_MS = 5 * 60 * 1000;
function readPending(): boolean {
  const at = Number(readStore(PENDING_KEY));
  return Boolean(at) && Date.now() - at < PENDING_MS;
}

function phaseOf(status: AuthStatus | null, fatal: ApiError | null, pending2fa: boolean): AuthPhase {
  if (fatal) return 'fatal';
  if (!status) return 'loading';
  if (status.setupRequired) return 'setup';
  if (!status.authenticated || !status.user) return status.twoFactorRequired || pending2fa ? 'twofactor' : 'login';
  if (status.user.mustChangePassword) return 'change-password';
  if (status.user.mustSetup2Fa) return 'setup-2fa';
  return 'ready';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t, setLang, setTheme } = useLang();
  const notify = useNotices();
  const [status, setStatusState] = useState<AuthStatus | null>(null);
  const [fatal, setFatal] = useState<ApiError | null>(null);
  const [pending2fa, setPending2fa] = useState(readPending);
  const tRef = useRef(t);
  tRef.current = t;

  const setStatus = useCallback((s: AuthStatus) => {
    setFatal(null);
    setStatusState(s);
  }, []);

  const load = useCallback(async () => {
    try {
      let s = await authApi.status();
      // An expired access ticket with a valid refresh token: renew quietly before showing the login.
      if (!s.setupRequired && !s.authenticated && !s.twoFactorRequired && (await refreshSession())) s = await authApi.status();
      setStatus(s);
    } catch (err) {
      if (err instanceof ApiError) setFatal(err);
      else throw err;
    }
  }, [setStatus]);

  useEffect(() => {
    installSessionHandler();
    void load();
    const offLost = onSessionLost(() => {
      setStatusState((prev) => (prev ? { ...prev, authenticated: false, user: null, twoFactorRequired: false } : prev));
      const text = tRef.current.auth.sessionEnded;
      notify.warn(text, text);
    });
    const offRefreshed = onSessionRefreshed((s) => setStatusState(s));
    // A new obligation (password change, 2FA setup) on a running session: reload the status, once for parallel 403s.
    let reloading = false;
    setObligationHandler(() => {
      if (reloading) return;
      reloading = true;
      authApi
        .status()
        .then(setStatus)
        .catch(() => undefined)
        .finally(() => {
          reloading = false;
        });
    });
    return () => {
      offLost();
      offRefreshed();
      setObligationHandler(null);
    };
  }, [load, notify, setStatus]);

  // The account's own language and theme win over the browser default once signed in.
  const user = status?.user ?? null;
  const appliedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!user || appliedFor.current === user.id) return;
    appliedFor.current = user.id;
    if (user.preferredLanguage) setLang(user.preferredLanguage);
    if (user.preferredTheme) setTheme(user.preferredTheme);
  }, [user, setLang, setTheme]);
  useEffect(() => {
    if (!user) appliedFor.current = null;
  }, [user]);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await authApi.status());
    } catch (err) {
      notify.error(tRef.current.auth.statusFailed, err);
    }
  }, [notify, setStatus]);

  const value = useMemo<AuthValue>(
    () => ({
      phase: phaseOf(status, fatal, pending2fa),
      status,
      user,
      isAdmin: user?.role === 'admin',
      fatal,
      retry: () => {
        setFatal(null);
        setStatusState(null);
        void load();
      },
      cancelTwoFactor: () => {
        removeStore(PENDING_KEY);
        setPending2fa(false);
      },
      setStatus,
      refreshStatus,
      login: async (userName, password) => {
        const res = await authApi.login(userName, password);
        if ('setupRequired' in res) setStatus(res);
        else {
          writeStore(PENDING_KEY, String(Date.now()));
          setPending2fa(true);
          setStatusState((prev) => (prev ? { ...prev, authenticated: false, user: null, twoFactorRequired: true } : prev));
        }
      },
      login2fa: async (body) => {
        setStatus(await authApi.login2fa(body));
        removeStore(PENDING_KEY);
        setPending2fa(false);
      },
      setup: async (setupCode, userName, password) => setStatus(await authApi.setup(setupCode, userName, password)),
      logout: async () => {
        removeStore(PENDING_KEY);
        setPending2fa(false);
        try {
          await authApi.logout();
        } catch (err) {
          notify.error(tRef.current.auth.signOutFailed, err);
        }
        await refreshStatus();
      },
      savePreferences: async (prefs) => {
        if (prefs.language) setLang(prefs.language);
        if (prefs.theme) setTheme(prefs.theme);
        if (!status?.authenticated) return;
        try {
          const updated = await accountApi.preferences({ language: prefs.language, theme: prefs.theme });
          setStatusState((prev) => (prev ? { ...prev, user: updated } : prev));
        } catch (err) {
          notify.error(tRef.current.account.lookFailed, err);
        }
      },
    }),
    [status, fatal, pending2fa, user, load, setStatus, refreshStatus, notify, setLang, setTheme],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
