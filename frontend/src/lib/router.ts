import { useSyncExternalStore } from 'react';

/**
 * The URL is the single source of truth for the visible view (page, admin tab, filters, open dialogs),
 * so a reload (F5) lands on exactly the same screen.
 */
const EVENT = 'par:navigate';

export type NavPatch = Record<string, string | null | undefined>;

function subscribe(cb: () => void): () => void {
  window.addEventListener('popstate', cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener('popstate', cb);
    window.removeEventListener(EVENT, cb);
  };
}

const getSearch = () => window.location.search;

export function useSearch(): string {
  return useSyncExternalStore(subscribe, getSearch, () => '');
}

/** Sets or removes query parameters. null/undefined/'' removes. Pushes a history entry unless `replace`. */
export function navigate(patch: NavPatch, opts: { replace?: boolean; reset?: string[] } = {}): void {
  const url = new URL(window.location.href);
  for (const key of opts.reset ?? []) url.searchParams.delete(key);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  if (url.search === window.location.search) return;
  if (opts.replace) window.history.replaceState({}, '', url);
  else window.history.pushState({}, '', url);
  window.dispatchEvent(new Event(EVENT));
}

// ---------- route table ----------

export type PageId = 'dashboard' | 'candidates' | 'whitelist' | 'logs' | 'admin' | 'account';

export const PAGES: PageId[] = ['dashboard', 'candidates', 'whitelist', 'logs', 'admin', 'account'];

/** Administration tabs in display order: Benutzer first, Aktivitätsprotokoll last. */
export type AdminSection =
  | 'users'
  | 'plex-users'
  | 'plex-server'
  | 'rules'
  | 'deletion'
  | 'paths'
  | 'discord'
  | 'updates'
  | 'activity';

export const ADMIN_SECTIONS: AdminSection[] = [
  'users',
  'plex-users',
  'plex-server',
  'rules',
  'deletion',
  'paths',
  'discord',
  'updates',
  'activity',
];

export const DEFAULT_ADMIN_SECTION: AdminSection = 'users';

/** Tabs of "Mein Konto" (variant B: segmented bar). */
export type AccountSection = 'password' | '2fa' | 'look';
export const ACCOUNT_SECTIONS: AccountSection[] = ['password', '2fa', 'look'];
export const DEFAULT_ACCOUNT_SECTION: AccountSection = 'password';

export interface Route {
  /** null when the URL names an unknown page or tab: render the 404 screen. */
  page: PageId | null;
  section: AdminSection | null;
  accountSection: AccountSection | null;
  /** Preview/diagnostic: ?status=403 renders that status screen. */
  status: number | null;
  about: boolean;
  manual: boolean;
}

export function parseRoute(params: URLSearchParams): Route {
  const status = Number(params.get('status'));
  const rawTab = params.get('tab');
  let page: PageId | null;
  let section: AdminSection | null = null;
  let accountSection: AccountSection | null = null;
  if (rawTab === null || rawTab === '') page = 'dashboard';
  else if (rawTab === 'settings') page = 'admin'; // old links
  else if ((PAGES as string[]).includes(rawTab)) page = rawTab as PageId;
  else page = null;

  if (page === 'admin') {
    const raw = params.get('section');
    if (raw === null || raw === '') section = DEFAULT_ADMIN_SECTION;
    else if ((ADMIN_SECTIONS as string[]).includes(raw)) section = raw as AdminSection;
    else page = null;
  }
  if (page === 'account') {
    const raw = params.get('section');
    if (raw === null || raw === '') accountSection = DEFAULT_ACCOUNT_SECTION;
    else if ((ACCOUNT_SECTIONS as string[]).includes(raw)) accountSection = raw as AccountSection;
    else page = null;
  }
  return {
    page,
    section,
    accountSection,
    status: [401, 403, 404, 429, 500, 503].includes(status) ? status : null,
    about: params.get('about') === '1',
    manual: params.get('manual') === '1',
  };
}

export function useRoute(): Route {
  const search = useSearch();
  return parseRoute(new URLSearchParams(search));
}

/** Pages keep their own filters in the URL; leaving a page drops them. */
export function goTo(page: PageId, extra: NavPatch = {}): void {
  navigate({ tab: page === 'dashboard' ? null : page, ...extra }, { reset: ['lib', 'section', 'dialog', 'uid', 'page', 'period', 'user', 'action'] });
}

export function goToAdmin(section: AdminSection): void {
  navigate({ tab: 'admin', section: section === DEFAULT_ADMIN_SECTION ? null : section }, { reset: ['lib', 'dialog', 'uid', 'page', 'period', 'user', 'action'] });
}

export function goToAccount(section: AccountSection): void {
  navigate({ tab: 'account', section: section === DEFAULT_ACCOUNT_SECTION ? null : section }, { reset: ['lib', 'dialog', 'uid'] });
}

export function setDialog(key: 'about' | 'manual', open: boolean): void {
  navigate({ [key]: open ? '1' : null });
}

/** Page-level dialogs (create user, reset 2FA, ...) live in the URL so a reload keeps them open. */
export function useDialogParam(): { dialog: string | null; uid: number | null } {
  const search = useSearch();
  const p = new URLSearchParams(search);
  const uid = Number(p.get('uid'));
  return { dialog: p.get('dialog'), uid: Number.isFinite(uid) && uid > 0 ? uid : null };
}

export function openDialog(name: string, uid?: number): void {
  navigate({ dialog: name, uid: uid === undefined ? null : String(uid) });
}

export function closeDialog(): void {
  navigate({ dialog: null, uid: null });
}
