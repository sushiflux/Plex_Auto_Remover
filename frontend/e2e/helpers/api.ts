import fs from 'node:fs';
import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { record, takeAccountCheck, takeSignIn } from './budget';
import { ADMIN, ADMIN_STATE_FILE, BASE_URL, FAKE_PLEX_CONTROL, PLEX_TOKEN, PLEX_URL, SETUP_CODE, START_PASSWORD, STATE_DIR, USER_PASSWORD } from './env';
import { totp } from './totp';

/** Every non-GET request needs this header (CSRF guard of the server). */
export const CSRF_HEADERS = { 'X-Requested-With': 'PlexAutoRemover' };

export type Role = 'admin' | 'viewer';

export interface ApiUser {
  id: number;
  userName: string;
  role: Role;
  twoFactorEnabled: boolean;
  mustChangePassword: boolean;
  mustSetup2Fa: boolean;
}

type StorageState = Awaited<ReturnType<APIRequestContext['storageState']>>;

export async function newApi(storageState?: string | StorageState): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: CSRF_HEADERS, storageState });
}

/** Fails with the full server answer, so a broken precondition is easy to read. */
export async function ok<T = unknown>(res: APIResponse, what: string): Promise<T> {
  if (!res.ok()) throw new Error(`${what}: HTTP ${res.status()} ${await res.text()}`);
  record('api');
  return (await res.json()) as T;
}

export async function authStatus(api: APIRequestContext): Promise<{ setupRequired: boolean; authenticated: boolean; user: ApiUser | null }> {
  return ok(await api.get('/api/auth/status'), 'GET /api/auth/status');
}

/** Password sign-in through the API (counts against the sign-in budget). The returned context carries the cookies. */
export async function apiLogin(userName: string, password: string): Promise<APIRequestContext> {
  await takeSignIn(userName);
  const api = await newApi();
  const res = await api.post('/api/auth/login', { data: { userName, password } });
  const body = await ok<{ twoFactorRequired?: boolean }>(res, `login ${userName}`);
  if (body.twoFactorRequired) throw new Error(`login ${userName}: second factor required, use apiLoginWith2fa`);
  return api;
}

/** Password plus TOTP sign-in through the API. `stepOffset` 1 because the setup confirmation used up the current step. */
export async function apiLoginWith2fa(userName: string, password: string, secret: string, stepOffset = 1): Promise<APIRequestContext> {
  await takeSignIn(userName, 2);
  const api = await newApi();
  await ok(await api.post('/api/auth/login', { data: { userName, password } }), `login ${userName}`);
  await ok(await api.post('/api/auth/login/2fa', { data: { code: totp(secret, stepOffset) } }), `login 2fa ${userName}`);
  return api;
}

/**
 * The administrator the whole suite works with. Created through the API when the instance is still fresh, otherwise
 * signed in. The session file is reused while it still works and is not older than 8 minutes.
 */
export async function ensureAdminState(): Promise<string> {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  if (fs.existsSync(ADMIN_STATE_FILE)) {
    const probe = await newApi(ADMIN_STATE_FILE);
    const status = await authStatus(probe);
    const ageMs = Date.now() - fs.statSync(ADMIN_STATE_FILE).mtimeMs;
    await probe.dispose();
    // The access cookie lives 15 minutes; renew the session well before that.
    if (status.authenticated && ageMs < 8 * 60_000) return ADMIN_STATE_FILE;
  }
  const api = await newApi();
  const status = await authStatus(api);
  let session: APIRequestContext;
  if (status.setupRequired) {
    if (!SETUP_CODE) throw new Error('The instance is fresh but E2E_SETUP_CODE is not set.');
    await takeSignIn();
    await ok(await api.post('/api/auth/setup', { data: { setupCode: SETUP_CODE, userName: ADMIN.userName, password: ADMIN.password } }), 'first setup');
    session = api;
  } else {
    await api.dispose();
    session = await apiLogin(ADMIN.userName, ADMIN.password);
  }
  await session.storageState({ path: ADMIN_STATE_FILE });
  await session.dispose();
  return ADMIN_STATE_FILE;
}

/** API session of the suite administrator. Dispose it when done. */
export async function adminApi(): Promise<APIRequestContext> {
  return newApi(await ensureAdminState());
}

let counter = 0;
/** Unique, valid user name (3-32 characters of A-Z a-z 0-9 . _ -). */
export function uniqueName(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36).slice(-5)}${counter}`.slice(0, 32);
}

/** Creates a user with the initial password; the user still has to change it. */
export async function createUser(admin: APIRequestContext, role: Role = 'viewer', prefix = `e2e-${role}`): Promise<ApiUser & { password: string }> {
  const userName = uniqueName(prefix);
  const user = await ok<ApiUser>(await admin.post('/api/admin/users', { data: { userName, role, initialPassword: START_PASSWORD } }), `create ${userName}`);
  return { ...user, password: START_PASSWORD };
}

export interface ActiveUser extends ApiUser {
  password: string;
  /** Signed-in API session of this user. */
  api: APIRequestContext;
  /** Browser session state of that sign-in. */
  state: StorageState;
}

/** A user without pending obligations, already signed in (costs one sign-in step). */
export async function createActiveUser(admin: APIRequestContext, role: Role = 'viewer', prefix?: string): Promise<ActiveUser> {
  const created = await createUser(admin, role, prefix);
  const api = await apiLogin(created.userName, created.password);
  await takeAccountCheck(created.userName);
  await ok(await api.post('/api/account/password', { data: { currentPassword: created.password, newPassword: USER_PASSWORD } }), 'change initial password');
  const state = await api.storageState();
  return { ...created, password: USER_PASSWORD, mustChangePassword: false, api, state };
}

/** Sets up two-factor for the signed-in user through the API; returns the secret and the recovery codes. */
export async function enableTwoFactor(api: APIRequestContext, userName: string): Promise<{ secret: string; recoveryCodes: string[] }> {
  const setup = await ok<{ secret: string }>(await api.post('/api/account/2fa/setup'), '2fa setup');
  await takeAccountCheck(userName);
  const confirmed = await ok<{ recoveryCodes: string[] }>(await api.post('/api/account/2fa/confirm', { data: { code: totp(setup.secret) } }), '2fa confirm');
  return { secret: setup.secret, recoveryCodes: confirmed.recoveryCodes };
}

/** A user with two-factor already on (costs one sign-in step). The TOTP code of the confirmation step is used up. */
export async function createTwoFactorUser(admin: APIRequestContext, role: Role = 'viewer'): Promise<ActiveUser & { secret: string; recoveryCodes: string[] }> {
  const active = await createActiveUser(admin, role, `e2e-2fa-${role}`);
  const tfa = await enableTwoFactor(active.api, active.userName);
  return { ...active, ...tfa, state: await active.api.storageState() };
}

// ---------------------------------------------------------------- fake Plex

export async function fakePlex<T = unknown>(path: string): Promise<T> {
  const api = await request.newContext();
  try {
    const res = await api.get(`${FAKE_PLEX_CONTROL}${path}`);
    return (await res.json()) as T;
  } finally {
    await api.dispose();
  }
}

export async function resetFakePlex(): Promise<void> {
  await fakePlex('/__reset');
}

/** Points the app at the fake Plex server (dry run on, Plex deletes the media). */
export async function configurePlex(admin: APIRequestContext, overrides: Record<string, unknown> = {}): Promise<void> {
  if (!PLEX_URL) throw new Error('E2E_PLEX_URL is not set; run through e2e/run.ps1.');
  const current = await ok<Record<string, unknown>>(await admin.get('/api/settings'), 'GET /api/settings');
  const body = {
    plexUrl: PLEX_URL,
    plexToken: PLEX_TOKEN,
    inactivityDays: 180,
    scanIntervalDays: 7,
    dryRun: true,
    autoDeleteOnScan: false,
    deleteEmptyFolders: true,
    discordWebhookUrl: '',
    clearDiscordWebhook: false,
    appPublicUrl: current.appPublicUrl ?? '',
    pathMappings: [],
    excludedLibraries: [],
    updateChannel: current.updateChannel ?? 'release',
    deletionMethod: 'plex',
    protectionRule: 'any',
    protectInProgress: true,
    perUserStateEnabled: false,
    watchlistProtection: false,
    notificationLanguage: current.notificationLanguage ?? 'de',
    ...overrides,
  };
  await ok(await admin.put('/api/settings', { data: body }), 'PUT /api/settings');
}

export interface Candidate {
  id: number;
  title: string;
  mediaType: string;
  fileSizeBytes: number;
}

export async function scan(admin: APIRequestContext): Promise<void> {
  await ok(await admin.post('/api/scan', { data: { sendNotification: false } }), 'POST /api/scan');
}

export async function candidates(admin: APIRequestContext): Promise<Candidate[]> {
  return ok(await admin.get('/api/candidates'), 'GET /api/candidates');
}

/** Fresh fake Plex, settings pointing at it, one scan: the candidate list is back to its starting point. */
export async function seedCandidates(admin: APIRequestContext): Promise<Candidate[]> {
  await resetFakePlex();
  await configurePlex(admin);
  // Whitelist entries from earlier specs would hide titles: remove them first.
  const list = await ok<Array<{ id: number }>>(await admin.get('/api/whitelist'), 'GET /api/whitelist');
  for (const entry of list) await ok(await admin.delete(`/api/whitelist/${entry.id}`), 'DELETE whitelist entry');
  await scan(admin);
  return candidates(admin);
}
