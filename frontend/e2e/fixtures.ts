import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { strings } from '../src/i18n';
import { SCREEN_ANCHORS } from '../src/lib/manualAnchors';
import { ensureAdminState, type ApiUser } from './helpers/api';
import { record, waitForApiRoom } from './helpers/budget';
import { WIDTHS, type Lang, type Theme } from './helpers/env';

export { expect };
export type Strings = (typeof strings)['de'];

type StorageStateArg = string | { cookies: unknown[]; origins: unknown[] } | undefined;

export interface SessionOptions {
  state?: StorageStateArg;
  lang?: Lang;
  theme?: Theme;
  /** 'seen': the intro and every screen's hints count as already shown; 'fresh': first start of the helper. */
  helper?: 'seen' | 'fresh';
  viewport?: { width: number; height: number };
  reducedMotion?: 'reduce' | 'no-preference';
}

/** What the guard collected during one test. */
export interface Guard {
  pageErrors: string[];
  nativeDialogs: string[];
  apiCalls: number;
}

/** Screens whose hints the 'seen' mode marks as shown (every key of the screen-to-manual map except sign-in screens). */
const HINT_SCREENS = Object.keys(SCREEN_ANCHORS).filter((id) => !['login', 'twofactor', 'setup'].includes(id));

async function prepareContext(context: BrowserContext, opts: Required<Pick<SessionOptions, 'lang' | 'theme' | 'helper'>>, guard: Guard): Promise<void> {
  await context.addInitScript(
    ({ theme, lang, helper, screens }) => {
      try {
        const setOnce = (key: string, value: string) => {
          if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
        };
        setOnce('par-theme', theme);
        setOnce('par-lang', lang);
        if (helper === 'seen') {
          setOnce('par-helper-intro', '1');
          for (const s of screens) setOnce(`par-helper-hints:${s}`, '1');
        }
      } catch {
        // storage not available on this origin (about:blank); nothing to prepare
      }
      // The copy buttons fall back to execCommand on plain http: remember what was copied.
      const w = window as unknown as { __copies: string[] };
      w.__copies = [];
      const orig = document.execCommand.bind(document);
      document.execCommand = (command: string, ...rest: [boolean?, string?]) => {
        if (command === 'copy') w.__copies.push(document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value ?? '');
        return orig(command, ...rest);
      };
    },
    { theme: opts.theme, lang: opts.lang, helper: opts.helper, screens: HINT_SCREENS },
  );
  const watch = (page: Page) => {
    page.on('pageerror', (e) => guard.pageErrors.push(`${e.name}: ${e.message}`));
    page.on('dialog', (d) => {
      guard.nativeDialogs.push(`${d.type()}: ${d.message()}`);
      void d.dismiss();
    });
  };
  context.on('page', watch);
  for (const p of context.pages()) watch(p);
  context.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/') && !path.endsWith('/thumb')) guard.apiCalls += 1;
  });
}

export interface Session {
  context: BrowserContext;
  page: Page;
}

interface Options {
  lang: Lang;
  theme: Theme;
  signedIn: 'none' | 'admin';
  helper: 'seen' | 'fresh';
}

interface Fixtures {
  guard: Guard;
  T: Strings;
  /** Opens an extra, independently configured browser context (own cookies); closed after the test. */
  newSession: (opts?: SessionOptions) => Promise<Session>;
}

async function openSession(browser: Browser, defaults: Required<Pick<SessionOptions, 'lang' | 'theme' | 'helper'>>, guard: Guard, opts: SessionOptions): Promise<Session> {
  const lang = opts.lang ?? defaults.lang;
  const context = await browser.newContext({
    storageState: opts.state as never,
    viewport: opts.viewport ?? WIDTHS.desktop,
    locale: lang === 'de' ? 'de-DE' : 'en-US',
    timezoneId: 'Europe/Berlin',
    reducedMotion: opts.reducedMotion,
  });
  await prepareContext(context, { lang, theme: opts.theme ?? defaults.theme, helper: opts.helper ?? defaults.helper }, guard);
  return { context, page: await context.newPage() };
}

export const test = base.extend<Options & Fixtures>({
  lang: ['de', { option: true }],
  theme: ['light', { option: true }],
  signedIn: ['none', { option: true }],
  helper: ['seen', { option: true }],

  // Collected per test; checked after it: an uncaught page error or a native dialog fails the test.
  guard: [
    async ({}, use) => {
      await waitForApiRoom();
      const guard: Guard = { pageErrors: [], nativeDialogs: [], apiCalls: 0 };
      await use(guard);
      record('api', guard.apiCalls);
      expect(guard.pageErrors, 'uncaught errors in the page').toEqual([]);
      expect(guard.nativeDialogs, 'native browser dialogs (window.confirm/alert/prompt) are not allowed').toEqual([]);
    },
    { auto: true },
  ],

  storageState: async ({ signedIn }, use) => {
    await use(signedIn === 'admin' ? await ensureAdminState() : undefined);
  },

  locale: async ({ lang }, use) => {
    await use(lang === 'de' ? 'de-DE' : 'en-US');
  },

  context: async ({ context, lang, theme, helper, guard }, use) => {
    await prepareContext(context, { lang, theme, helper }, guard);
    await use(context);
  },

  T: async ({ lang }, use) => {
    await use(strings[lang]);
  },

  newSession: async ({ browser, lang, theme, helper, guard }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (opts = {}) => {
      const session = await openSession(browser, { lang, theme, helper }, guard, opts);
      opened.push(session.context);
      return session;
    });
    for (const c of opened) await c.close();
  },
});

export type { ApiUser };
