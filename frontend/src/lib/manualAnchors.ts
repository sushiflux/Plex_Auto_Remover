import type { Route } from './router';

/**
 * Context help: every page and tab maps to a named destination of the PDF manual (same ids in both languages).
 * The manual opens at `/api/manual/{lang}#nameddest=<id>`. A test checks that every id in MANUAL_ANCHORS exists
 * in the shipped PDFs and that SCREEN_ANCHORS only uses ids from that list.
 */
export const MANUAL_ANCHORS = [
  'uebersicht',
  'kandidaten',
  'nie-loeschen',
  'loeschprotokoll',
  'admin-benutzer',
  'admin-plex-benutzer',
  'admin-aktivitaet',
  'admin-plex-server',
  'admin-pruefregeln',
  'admin-loeschen',
  'admin-pfad-mapping',
  'admin-discord',
  'admin-updates',
  'konto',
  'anmeldung',
  'einrichtung',
] as const;

export type ManualAnchor = (typeof MANUAL_ANCHORS)[number];

/** Screen id (see helper/hints.ts `screenIdFor`) to manual anchor. */
export const SCREEN_ANCHORS: Record<string, ManualAnchor> = {
  dashboard: 'uebersicht',
  candidates: 'kandidaten',
  whitelist: 'nie-loeschen',
  logs: 'loeschprotokoll',
  'admin:users': 'admin-benutzer',
  'admin:plex-users': 'admin-plex-benutzer',
  'admin:activity': 'admin-aktivitaet',
  'admin:plex-server': 'admin-plex-server',
  'admin:rules': 'admin-pruefregeln',
  'admin:deletion': 'admin-loeschen',
  'admin:paths': 'admin-pfad-mapping',
  'admin:discord': 'admin-discord',
  'admin:updates': 'admin-updates',
  'account:password': 'konto',
  'account:2fa': 'konto',
  'account:look': 'konto',
  // Sign-in screens (the manual is only reachable once signed in; the anchor documents where they are described).
  login: 'anmeldung',
  twofactor: 'anmeldung',
  setup: 'einrichtung',
};

/** Screen id of the current route, the key into SCREEN_ANCHORS. */
export function screenIdFor(route: Route): string | null {
  if (!route.page) return null;
  if (route.page === 'admin') return `admin:${route.section}`;
  if (route.page === 'account') return `account:${route.accountSection}`;
  return route.page;
}

export function manualAnchorFor(route: Route): ManualAnchor | null {
  const id = screenIdFor(route);
  return id ? (SCREEN_ANCHORS[id] ?? null) : null;
}

export function manualUrl(lang: 'de' | 'en', anchor: ManualAnchor | null): string {
  return `/api/manual/${lang}${anchor ? `#nameddest=${anchor}` : ''}`;
}
