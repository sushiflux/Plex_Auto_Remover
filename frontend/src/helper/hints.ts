import { readStore, removeStore, removeStoreByPrefix, writeStore } from '../lib/storage';
import { helperEvents } from './helperEvents';

/**
 * Hint steps per main screen, in reading order. Each id marks a real control with `data-hint="<id>"`;
 * the texts are in i18n `helper.hints`. A control that is not on the page right now is skipped.
 * A new main control gets its `data-hint` and its entry here in the same change.
 */
const TAIL = ['help', 'manual'];

const SCREEN_HINTS: Record<string, string[]> = {
  dashboard: ['scan', 'stats', 'mode', 'nav-admin', 'user', 'theme', ...TAIL],
  candidates: ['libs', 'sort', 'view', 'selectall', 'delete', ...TAIL],
  whitelist: ['wl-list', ...TAIL],
  logs: ['log-list', ...TAIL],
  'admin:users': ['tabs', 'usr-create', 'usr-enforce', 'usr-matrix', ...TAIL],
  'admin:activity': ['tabs', 'act-filters', 'act-table', ...TAIL],
  'account:password': ['acct-tabs', 'acct-password', ...TAIL],
  'account:2fa': ['acct-tabs', 'acct-2fa', ...TAIL],
  'account:look': ['acct-tabs', 'acct-look', 'acct-helper', ...TAIL],
  'admin:plex-users': ['tabs', 'pu-refresh', 'pu-table', ...TAIL],
  'admin:plex-server': ['tabs', 'srv-url', 'srv-test', 'save', ...TAIL],
  'admin:rules': ['tabs', 'rule-days', 'rule-protection', 'save', ...TAIL],
  'admin:deletion': ['tabs', 'del-method', 'del-dry', 'save', ...TAIL],
  'admin:paths': ['tabs', 'path-add', 'save', ...TAIL],
  'admin:discord': ['tabs', 'dc-test', 'save', ...TAIL],
  'admin:updates': ['tabs', 'up-channel', 'save', ...TAIL],
};

export { screenIdFor } from '../lib/manualAnchors';

export function hintIdsFor(screenId: string): string[] {
  return SCREEN_HINTS[screenId] ?? [];
}

/** The element a hint points at, or null when it is missing or not visible right now. */
export function findHintTarget(id: string): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(`[data-hint="${id}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

const INTRO_KEY = 'par-helper-intro';
const HINT_PREFIX = 'par-helper-hints:';

export const helperSeen = {
  intro: () => readStore(INTRO_KEY) === '1',
  markIntro: () => writeStore(INTRO_KEY, '1'),
  hints: (screenId: string) => readStore(HINT_PREFIX + screenId) === '1',
  markHints: (screenId: string) => writeStore(HINT_PREFIX + screenId, '1'),
};

/**
 * Forgets the "seen" state of the intro and every screen's hints (per browser, in-memory fallback included)
 * and starts the intro again. The account page in phase 2 calls this from its "Restart introduction" button.
 */
export function resetHelper(): void {
  removeStore(INTRO_KEY);
  removeStoreByPrefix(HINT_PREFIX);
  window.dispatchEvent(new Event(helperEvents.RESET_EVENT));
}
