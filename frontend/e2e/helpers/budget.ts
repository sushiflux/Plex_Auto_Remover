import fs from 'node:fs';
import path from 'node:path';
import { STATE_DIR } from './env';

/**
 * Pacing against the server's real rate limits, so a long run never trips them:
 *   ip     10 sign-in steps (setup, login, login/2fa) per minute and client address  -> stay at 8
 *   user:x  5 password or code checks per minute and user name (login, login/2fa, own password change,
 *           2FA confirm/disable, new recovery codes)                                  -> stay at 4
 *   api   300 API requests per minute and client address (thumbnails have their own bucket) -> stay at 220
 * The journal lives in a file because Playwright starts a fresh worker process after a failed test.
 * Waiting here is quota pacing against a fixed server window, not synchronisation with the UI.
 */
const WINDOW_MS = 62_000;
const FILE = path.join(STATE_DIR, 'budget.json');

type Journal = Record<string, number[]>;

const limitFor = (key: string) => (key === 'ip' ? 8 : key.startsWith('user:') ? 4 : 220);

function load(): Journal {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8')) as Journal;
  } catch {
    return {};
  }
}

function save(journal: Journal): void {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(journal));
}

const prune = (list: number[] | undefined, now: number) => (list ?? []).filter((t) => now - t < WINDOW_MS);

/** Waits until every named bucket has room for its count, then books all of them. */
async function takeAll(wanted: Array<[string, number]>): Promise<void> {
  for (;;) {
    const now = Date.now();
    const journal = load();
    let waitUntil = 0;
    for (const [key, count] of wanted) {
      const list = prune(journal[key], now);
      const limit = limitFor(key);
      if (list.length + count > limit) {
        const oldest = list[Math.max(0, list.length + count - limit - 1)];
        waitUntil = Math.max(waitUntil, oldest + WINDOW_MS + 50);
      }
    }
    if (waitUntil === 0) {
      for (const [key, count] of wanted) journal[key] = [...prune(journal[key], now), ...Array<number>(count).fill(now)];
      save(journal);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(250, waitUntil - now)));
  }
}

const userKey = (name: string) => `user:${name.toLowerCase()}`;

/** A sign-in step (setup, login, login/2fa): counts for the address and, when named, for the user. */
export function takeSignIn(userName?: string, count = 1): Promise<void> {
  const wanted: Array<[string, number]> = [['ip', count]];
  if (userName) wanted.push([userKey(userName), count]);
  return takeAll(wanted);
}

/** A check that only counts per user (own password change, 2FA confirm, disable, recovery codes). */
export function takeAccountCheck(userName: string, count = 1): Promise<void> {
  return takeAll([[userKey(userName), count]]);
}

/** Records API requests that already happened (browser traffic). */
export function record(bucket: 'api', count = 1): void {
  const now = Date.now();
  const journal = load();
  journal[bucket] = [...prune(journal[bucket], now), ...Array<number>(count).fill(now)];
  save(journal);
}

/** Waits (without booking) until the API bucket has room for roughly one test's worth of requests. */
export async function waitForApiRoom(expected = 160): Promise<void> {
  for (;;) {
    const now = Date.now();
    const list = prune(load().api, now);
    if (list.length + expected <= 300 - 40) return;
    const oldest = list[Math.max(0, list.length + expected - 260)];
    await new Promise((resolve) => setTimeout(resolve, Math.max(250, oldest + WINDOW_MS - now + 50)));
  }
}
