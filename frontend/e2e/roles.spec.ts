import { request } from '@playwright/test';
import { test, expect } from './fixtures';
import { adminApi, createActiveUser, newApi, seedCandidates, type ActiveUser } from './helpers/api';
import { BASE_URL } from './helpers/env';
import { fill, notices } from './helpers/ui';

/**
 * Roles. A viewer sees the lists and may keep titles; everything that changes the installation is hidden in the UI AND
 * refused by the server (403 forbidden), whatever the UI does.
 */
test.describe.configure({ mode: 'serial' });

let viewer: ActiveUser;

test.beforeAll(async () => {
  const admin = await adminApi();
  await seedCandidates(admin);
  viewer = await createActiveUser(admin, 'viewer', 'e2e-viewer');
  await admin.dispose();
});

test.describe('in the browser', () => {
  test('the viewer sees no administration, no scan button and a role label', async ({ newSession, T }) => {
    const { page } = await newSession({ state: viewer.state });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: T.dashboard.title, level: 1 })).toBeVisible();
    await expect(page.getByTestId('user-area')).toContainText(T.account.roles.viewer);
    await expect(page.getByRole('link', { name: T.nav.admin })).toHaveCount(0);
    await expect(page.getByRole('button', { name: T.dashboard.scanNow })).toHaveCount(0);
    // the statistics still load
    await expect(page.getByText(T.dashboard.potentialSavings)).toBeVisible();
  });

  test('on the candidates the viewer can look and keep, but not select or delete', async ({ newSession, T }) => {
    const { page } = await newSession({ state: viewer.state });
    await page.goto('/?tab=candidates');
    await expect(page.locator('.cv-auto span.font-semibold').first()).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: T.candidates.selectAll })).toHaveCount(0);
    await expect(page.getByRole('button', { name: new RegExp(`^${T.candidates.deleteSelected}`) })).toHaveCount(0);
    await expect(page.getByRole('button', { name: T.candidates.keep }).first()).toBeVisible();

    const before = await page.locator('.cv-auto span.font-semibold').count();
    const title = (await page.locator('.cv-auto span.font-semibold').first().innerText()).replace(/ \(\d+\)$/, '');
    await page.getByRole('button', { name: T.candidates.keep }).first().click();
    await expect(notices(page)).toContainText(fill(T.candidates.keepDone, { title }));
    await expect(page.locator('.cv-auto span.font-semibold')).toHaveCount(before - 1);
  });

  test('the whitelist is read-only for the viewer', async ({ newSession, T }) => {
    const { page } = await newSession({ state: viewer.state });
    await page.goto('/?tab=whitelist');
    await expect(page.getByRole('heading', { name: T.whitelist.title, level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: T.whitelist.remove })).toHaveCount(0);
  });

  test('opening the administration address shows the English 403 page, not the administration', async ({ newSession }) => {
    const { page } = await newSession({ state: viewer.state });
    await page.goto('/?tab=admin&section=plex-server');
    await expect(page.getByTestId('status-403')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
  });
});

test.describe('on the server', () => {
  const forbidden: Array<[string, 'get' | 'post' | 'put' | 'delete', string, unknown?]> = [
    ['settings', 'get', '/api/settings'],
    ['save settings', 'put', '/api/settings', { plexUrl: 'http://127.0.0.1:1', dryRun: false }],
    ['test the Plex connection', 'post', '/api/settings/test-plex', { plexUrl: 'http://127.0.0.1:1' }],
    ['Plex users', 'get', '/api/plex-users'],
    ['refresh Plex users', 'post', '/api/plex-users/refresh'],
    ['scan', 'post', '/api/scan', { sendNotification: false }],
    ['delete candidates', 'post', '/api/candidates/delete', { candidateIds: [1] }],
    ['remove a whitelist entry', 'delete', '/api/whitelist/1'],
    ['list users', 'get', '/api/admin/users'],
    ['create a user', 'post', '/api/admin/users', { userName: 'sneaky', role: 'admin', initialPassword: 'Sneaky-Passwort-1' }],
    ['change a user', 'put', '/api/admin/users/1', { role: 'viewer' }],
    ['delete a user', 'delete', '/api/admin/users/1'],
    ['activity log', 'get', '/api/admin/activity'],
    ['security settings', 'get', '/api/admin/security'],
    ['enforce two-factor', 'put', '/api/admin/security', { enforce2Fa: true }],
    ['forced update check', 'get', '/api/updates?force=true'],
  ];

  for (const [name, method, url, data] of forbidden) {
    test(`refuses the viewer: ${name}`, async () => {
      const api = await newApi(viewer.state);
      const res = await api[method](url, data === undefined ? {} : { data });
      expect(res.status(), `${method.toUpperCase()} ${url}`).toBe(403);
      expect((await res.json()).code).toBe('forbidden');
      await api.dispose();
    });
  }

  test('allows the viewer what a viewer may do', async () => {
    const api = await newApi(viewer.state);
    for (const url of ['/api/dashboard', '/api/candidates', '/api/whitelist', '/api/logs', '/api/account', '/api/updates']) {
      expect((await api.get(url)).status(), url).toBe(200);
    }
    await api.dispose();
  });

  test('refuses a request without any session with 401 on every protected area', async () => {
    const api = await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { 'X-Requested-With': 'PlexAutoRemover' } });
    for (const url of ['/api/dashboard', '/api/settings', '/api/admin/users', '/api/account', '/api/candidates']) {
      const res = await api.get(url);
      expect(res.status(), url).toBe(401);
      expect((await res.json()).code).toBe('not_authenticated');
    }
    await api.dispose();
  });

  test('a viewer cannot raise their own role', async () => {
    const api = await newApi(viewer.state);
    const res = await api.put(`/api/admin/users/${viewer.id}`, { data: { role: 'admin' } });
    expect(res.status()).toBe(403);
    const me = await (await api.get('/api/account')).json();
    expect(me.role).toBe('viewer');
    await api.dispose();
  });
});
