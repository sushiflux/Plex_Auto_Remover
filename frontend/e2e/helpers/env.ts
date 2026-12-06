import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Folder of the e2e suite (ESM has no __dirname). */
export const E2E_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Per-run state (admin session, pacing journal). Git-ignored. */
export const STATE_DIR = path.join(E2E_DIR, '.auth');

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5282';
export const SETUP_CODE = process.env.E2E_SETUP_CODE ?? '';

/** Fake Plex as the app sees it (stored in the app's settings). */
export const PLEX_URL = process.env.E2E_PLEX_URL ?? '';
/** Fake Plex as the tests see it (control endpoints such as /__log). */
export const FAKE_PLEX_CONTROL = process.env.E2E_FAKE_PLEX_CONTROL ?? PLEX_URL;
export const PLEX_TOKEN = 'FAKE-OWNER-TOKEN';

/** The first administrator, created by the first-setup spec. Throw-away credentials of the throw-away instance. */
export const ADMIN = { userName: 'admin', password: 'Admin-Passwort-2026' } as const;

/** Initial password of users created through the admin API; they must change it at the first sign-in. */
export const START_PASSWORD = 'Start-Passwort-1';
/** Password test users end up with after the forced change. */
export const USER_PASSWORD = 'Neues-Passwort-2027';

export const ADMIN_STATE_FILE = path.join(STATE_DIR, 'admin.json');

export const WIDTHS = { desktop: { width: 1280, height: 800 }, narrow: { width: 375, height: 812 } } as const;
export type WidthName = keyof typeof WIDTHS;
export type Lang = 'de' | 'en';
export type Theme = 'light' | 'dark';
