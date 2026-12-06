import { request } from '@playwright/test';
import { test, expect } from './fixtures';
import { BASE_URL } from './helpers/env';
import { expectSignedIn } from './helpers/ui';

test.describe('server', () => {
  test('health and meta are public and report the version', async () => {
    const api = await request.newContext({ baseURL: BASE_URL });
    const health = await api.get('/api/health');
    expect(health.status()).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok' });
    const meta = await (await api.get('/api/meta')).json();
    expect(meta.productName).toBe('Plex Auto Remover');
    expect(meta.version).toMatch(/\d/);
    await api.dispose();
  });

  test('the security headers are set and the CSP allows no external hosts', async () => {
    const api = await request.newContext({ baseURL: BASE_URL });
    const res = await api.get('/');
    const csp = res.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toMatch(/https?:\/\//);
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    await api.dispose();
  });

  test('API answers are JSON errors with a stable code, never index.html', async () => {
    const api = await request.newContext({ baseURL: BASE_URL });
    const unknown = await api.get('/api/does-not-exist');
    expect(unknown.status()).toBe(404);
    expect(await unknown.json()).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    const guarded = await api.get('/api/candidates');
    expect(guarded.status()).toBe(401);
    expect((await guarded.json()).code).toBe('not_authenticated');
    await api.dispose();
  });

  test('a write without the CSRF header is refused', async () => {
    const api = await request.newContext({ baseURL: BASE_URL });
    const res = await api.post('/api/auth/login', { data: { userName: 'x', password: 'y' } });
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe('csrf_header_missing');
    await api.dispose();
  });
});

test.describe('signed out', () => {
  test('the sign-in page loads with version below the form and no copyright notice', async ({ page, T }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
    await expect(page.getByTestId('auth-version')).toContainText(/\d/);
    await expect(page.locator('.brand .feat')).toHaveCount(5);
    const text = await page.locator('body').innerText();
    expect(text).not.toContain('©');
  });
});

test.describe('signed in as administrator', () => {
  test.use({ signedIn: 'admin' });

  test('the overview loads and every main page opens without a page error', async ({ page, T }) => {
    await page.goto('/');
    await expectSignedIn(page, 'admin');
    await expect(page.getByRole('heading', { name: T.dashboard.title, level: 1 })).toBeVisible();
    for (const [path, heading] of [
      ['/?tab=candidates', T.candidates.title],
      ['/?tab=whitelist', T.whitelist.title],
      ['/?tab=logs', T.logs.title],
      ['/?tab=admin', T.admin.title],
      ['/?tab=account', T.account.title],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    }
  });

  test('the sidebar names every section and shows the user area below the administration entry', async ({ page, T }) => {
    await page.goto('/');
    const nav = page.getByRole('complementary', { name: T.nav.main });
    for (const label of [T.nav.dashboard, T.nav.candidates, T.nav.whitelist, T.nav.logs, T.nav.admin]) {
      await expect(nav.getByRole('link', { name: label })).toBeVisible();
    }
    const admin = await nav.getByRole('link', { name: T.nav.admin }).boundingBox();
    const user = await page.getByTestId('user-area').boundingBox();
    expect(admin!.y).toBeLessThan(user!.y);
  });
});
