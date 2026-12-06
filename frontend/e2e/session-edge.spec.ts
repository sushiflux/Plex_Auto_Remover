import { test, expect } from './fixtures';
import { adminApi, createActiveUser, seedCandidates } from './helpers/api';
import { lastCopied, notices, openUserMenuItem } from './helpers/ui';

/**
 * Session upkeep in the corners: a refresh that fails for a reason other than "session gone" keeps the user in the
 * app with a copyable notice, a really lost session is announced exactly once however many requests failed, and what the
 * browser loads without retry logic (posters) renews the session first.
 */
const REFRESH = '**/api/auth/refresh';

test.describe('a refresh that fails for another reason than 401', () => {
  const cases: Array<{ name: string; respond: (route: import('@playwright/test').Route) => Promise<void>; code?: string }> = [
    { name: 'server error 503', respond: (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'unavailable', message: 'Dienst nicht bereit' }) }) },
    { name: 'rate limit 429', respond: (r) => r.fulfill({ status: 429, headers: { 'Retry-After': '30' }, contentType: 'application/json', body: JSON.stringify({ code: 'rate_limited', message: 'Zu viele Anfragen' }) }) },
    { name: 'no network', respond: (r) => r.abort('connectionrefused') },
  ];

  for (const c of cases) {
    test(`${c.name}: the user stays in the app, the banner is copyable and names the code, the next try works`, async ({ newSession, T }) => {
      const admin = await adminApi();
      const user = await createActiveUser(admin, 'viewer', 'e2e-rf');
      await admin.dispose();
      const { page, context } = await newSession({ state: user.state });
      await page.goto('/?tab=logs');
      await expect(page.getByTestId('user-area')).toContainText(user.userName);
      await context.clearCookies({ name: 'par_at' });
      await page.route(REFRESH, c.respond);

      await openUserMenuItem(page, T.auth.twoFactor);
      const banner = notices(page).getByRole('alert');
      await expect(banner).toContainText('session_refresh_failed');
      await expect(banner).toContainText(T.account.loadFailed);
      // still signed in: no sign-in screen, the page is the account page, the input would be kept
      await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toHaveCount(0);
      await expect(page.getByTestId('user-area')).toBeVisible();
      await expect(page.getByRole('heading', { name: T.account.title, level: 1 })).toBeVisible();
      // complete text, copyable
      await banner.getByRole('button', { name: T.common.details }).click();
      await expect(banner).toContainText(T.errors.sessionRefreshFailed);
      await banner.getByRole('button', { name: T.common.copyAria }).click();
      const copied = await lastCopied(page);
      expect(copied).toContain('session_refresh_failed');
      expect(copied).toContain('/api/auth/refresh');

      // the failure was transient: once the refresh works again "Try again" loads the section
      await page.unroute(REFRESH);
      await page.getByRole('button', { name: T.common.retry }).click();
      await expect(page.getByRole('heading', { name: T.account.tfaTitle })).toBeVisible();
      await expect(page.getByTestId('user-area')).toContainText(user.userName);
    });
  }

  test('only a 401 from the refresh shows the sign-in, with the "session ended" notice and the same address', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-r401');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=logs');
    await expect(page.getByTestId('user-area')).toBeVisible();
    await context.clearCookies({ name: 'par_at' });
    await page.route(REFRESH, (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'not_authenticated', message: 'Sitzung beendet' }) }));
    await openUserMenuItem(page, T.auth.twoFactor);
    await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
    await expect(page.getByText(T.auth.sessionEnded)).toBeVisible();
    expect(page.url()).toContain('tab=account');
  });
});

test.describe('many requests failing at once', () => {
  test('five parallel requests that all fail the refresh with 401 announce the lost session exactly once', async ({ newSession, T }) => {
    const admin = await adminApi();
    await seedCandidates(admin);
    const user = await createActiveUser(admin, 'admin', 'e2e-par');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=candidates');
    await expect(page.locator('.cv-auto span.font-semibold').first()).toBeVisible();

    let refreshCalls = 0;
    await page.route(REFRESH, async (r) => {
      refreshCalls += 1;
      await r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'not_authenticated', message: 'Sitzung beendet' }) });
    });
    // "keep" succeeds, and right after it the app reloads dashboard, candidates, whitelist, log and settings at once:
    // the access cookie vanishes between the answer and that reload
    await page.route('**/api/candidates/*/keep', async (route) => {
      const response = await route.fetch();
      await context.clearCookies({ name: 'par_at' });
      await route.fulfill({ response });
    });
    await page.getByRole('button', { name: T.candidates.keep }).first().click();

    await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
    await expect(notices(page).getByText(T.auth.sessionEnded)).toHaveCount(1);
    expect(refreshCalls, 'one shared refresh for all parallel requests').toBe(1);
    await expect(notices(page).getByRole('alert')).toHaveCount(0);
  });
});

test.describe('posters', () => {
  test('a poster that fails because the access ticket expired is loaded again after the silent refresh', async ({ newSession, T }) => {
    const admin = await adminApi();
    await seedCandidates(admin);
    const user = await createActiveUser(admin, 'viewer', 'e2e-poster');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=whitelist');
    await expect(page.getByTestId('user-area')).toBeVisible();
    await context.clearCookies({ name: 'par_at' });

    const thumbs: Array<{ url: string; status: number }> = [];
    page.on('response', (r) => {
      if (/\/api\/candidates\/\d+\/thumb/.test(r.url())) thumbs.push({ url: r.url(), status: r.status() });
    });
    await page.getByRole('link', { name: T.nav.candidates }).click();
    await expect(page.locator('.cv-auto span.font-semibold').first()).toBeVisible();
    // posters of titles that have one end up as real images (naturalWidth > 0), after exactly one retry each
    await expect
      .poll(async () => page.locator('.cv-auto img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(2);
    expect(thumbs.some((t) => t.status === 401)).toBe(true);
    expect(thumbs.some((t) => t.status === 200 && t.url.includes('r=1'))).toBe(true);
    expect(thumbs.filter((t) => t.status === 401).length).toBeLessThanOrEqual(thumbs.filter((t) => t.status === 200).length);
  });
});
