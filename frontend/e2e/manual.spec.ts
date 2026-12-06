import { test, expect } from './fixtures';
import { SCREEN_ANCHORS } from '../src/lib/manualAnchors';
import { adminApi, createActiveUser, newApi } from './helpers/api';
import { strings } from '../src/i18n';

/**
 * The manual opens from the help icon at the section of the screen the user is on, in the UI language, and keeps
 * working after the access cookie expired (the dialog renews the session first, because the browser loads the PDF
 * without any retry logic).
 */
const PATHS: Record<string, string> = {
  dashboard: '/',
  candidates: '/?tab=candidates',
  whitelist: '/?tab=whitelist',
  logs: '/?tab=logs',
  'admin:users': '/?tab=admin',
  'admin:plex-users': '/?tab=admin&section=plex-users',
  'admin:activity': '/?tab=admin&section=activity',
  'admin:plex-server': '/?tab=admin&section=plex-server',
  'admin:rules': '/?tab=admin&section=rules',
  'admin:deletion': '/?tab=admin&section=deletion',
  'admin:paths': '/?tab=admin&section=paths',
  'admin:discord': '/?tab=admin&section=discord',
  'admin:updates': '/?tab=admin&section=updates',
  'account:password': '/?tab=account',
  'account:2fa': '/?tab=account&section=2fa',
  'account:look': '/?tab=account&section=look',
};

test.describe('manual', () => {
  test.use({ signedIn: 'admin' });

  test('every screen with a manual section opens it at that section', async ({ page, T }) => {
    const wrong: string[] = [];
    for (const [screen, path] of Object.entries(PATHS)) {
      await page.goto(path);
      await page.getByRole('button', { name: T.nav.manual, exact: true }).first().click();
      const frame = page.locator('iframe[data-anchor]');
      await expect(frame).toHaveCount(1);
      const src = await frame.getAttribute('src');
      if (src !== `/api/manual/de#nameddest=${SCREEN_ANCHORS[screen]}`) wrong.push(`${screen}: ${src}`);
      await page.keyboard.press('Escape');
      await expect(page.locator('iframe[data-anchor]')).toHaveCount(0);
    }
    expect(wrong).toEqual([]);
  });

  test('the dialog stays in the address, so a reload keeps it open, and Esc closes it', async ({ page, T }) => {
    await page.goto('/?tab=whitelist');
    await page.getByRole('button', { name: T.nav.manual, exact: true }).first().click();
    expect(page.url()).toContain('manual=1');
    await page.reload();
    await expect(page.locator('iframe[data-anchor]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('iframe[data-anchor]')).toHaveCount(0);
    expect(page.url()).not.toContain('manual=1');
  });

  test('the PDFs are served in both languages, also as a download, and only to signed-in users', async () => {
    const admin = await adminApi();
    for (const [lang, name] of [['de', 'Handbuch'], ['en', 'Handbook']] as const) {
      const res = await admin.get(`/api/manual/${lang}`);
      expect(res.status(), lang).toBe(200);
      expect(res.headers()['content-type']).toContain('application/pdf');
      expect((await res.body()).subarray(0, 5).toString()).toBe('%PDF-');
      const download = await admin.get(`/api/manual/${lang}?download=true`);
      expect(download.headers()['content-disposition']).toContain(name);
    }
    await admin.dispose();
    const anonymous = await newApi();
    expect((await anonymous.get('/api/manual/de')).status()).toBe(401);
    await anonymous.dispose();
  });
});

test.describe('manual in English and after the session ticket expired', () => {
  test('the English UI opens the English manual', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-manual');
    await admin.dispose();
    const { page } = await newSession({ state: user.state, lang: 'en' });
    await page.goto('/?tab=whitelist');
    await page.getByRole('button', { name: strings.en.nav.manual, exact: true }).first().click();
    await expect(page.locator('iframe[data-anchor]')).toHaveAttribute('src', '/api/manual/en#nameddest=nie-loeschen');
    void T;
  });

  test('with an expired access cookie the manual still loads (the dialog renews the session before the browser asks for the PDF)', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-manual2');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=logs');
    await expect(page.getByTestId('user-area')).toBeVisible();
    await context.clearCookies({ name: 'par_at' });
    const pdf = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/manual/de');
    await page.getByRole('button', { name: T.nav.manual, exact: true }).first().click();
    expect((await pdf).status()).toBe(200);
    await expect(page.locator('iframe[data-anchor]')).toHaveCount(1);
  });

  test('the download link also renews the session first', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-manual3');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=logs');
    await page.getByRole('button', { name: T.nav.manual, exact: true }).first().click();
    await expect(page.locator('iframe[data-anchor]')).toHaveCount(1);
    await context.clearCookies({ name: 'par_at' });
    // the app trusts a session check for 30 s: let the page believe that time has passed since the dialog opened
    await page.evaluate(() => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + 40_000;
    });
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: T.common.manualDownload }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  });
});
