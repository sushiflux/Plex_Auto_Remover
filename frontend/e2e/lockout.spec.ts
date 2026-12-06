import { test, expect } from './fixtures';
import { adminApi, apiLogin, createUser, newApi, ok } from './helpers/api';
import { takeSignIn } from './helpers/budget';
import { START_PASSWORD } from './helpers/env';
import { notices, uiSignIn } from './helpers/ui';

/**
 * Sign-in lockout: 5 failed password checks in a row for one user name from one client network lock that name for that
 * network for 15 minutes (403 account_locked). The whole suite runs from one address, so only that case is covered; "another
 * network is not affected" cannot be shown from here. An administrator's password reset lifts the lock for all networks.
 * Every sign-in step goes through the suite's pacing, so this test spends a few minutes waiting for the per-user budget.
 */
test('five wrong passwords lock the name; the locked answer is explained; an admin reset lifts it', async ({ page, T }) => {
  const admin = await adminApi();
  const user = await createUser(admin, 'viewer', 'e2e-lock');

  // four failures through the API (a streak of 4 does not lock)
  for (let i = 1; i <= 4; i++) {
    await takeSignIn(user.userName);
    const api = await newApi();
    const res = await api.post('/api/auth/login', { data: { userName: user.userName, password: `Falsch-${i}-Passwort-9` } });
    expect(res.status(), `failure ${i}`).toBe(401);
    expect((await res.json()).code).toBe('invalid_credentials');
    await api.dispose();
  }

  // the fifth failure in the browser already ends in the lock: the answer names it instead of "wrong password"
  await page.goto('/');
  await uiSignIn(page, T, user.userName, 'Falsch-5-Passwort-9');
  const banner = notices(page).getByRole('alert');
  await expect(banner).toContainText('account_locked');
  await expect(page.getByText(T.auth.badCredentials)).toHaveCount(0);

  // the name is locked: even the right password is refused, with a clear reason and the time to wait
  await takeSignIn(user.userName);
  const probe = await newApi();
  const locked = await probe.post('/api/auth/login', { data: { userName: user.userName, password: START_PASSWORD } });
  expect(locked.status()).toBe(403);
  const body = await locked.json();
  expect(body).toMatchObject({ code: 'account_locked' });
  expect(Number(body.params?.minutes)).toBeGreaterThan(0);
  expect(Number(body.params?.minutes)).toBeLessThanOrEqual(15);
  await probe.dispose();

  await expect(banner).toContainText(T.auth.signInFailed);
  await banner.getByRole('button', { name: T.common.details }).click();
  await expect(banner).toContainText(/vorübergehend gesperrt/);
  await expect(banner).toContainText(/\d+ Minute/);
  // still on the sign-in screen, not signed in
  await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();

  // an administrator's password reset lifts the lock at once (for every network)
  const list = await ok<Array<{ id: number; userName: string; lockedUntil: string | null }>>(await admin.get('/api/admin/users'), 'users');
  expect(list.find((u) => u.userName === user.userName)?.lockedUntil, 'the user list shows the lock').not.toBeNull();
  await ok(await admin.post(`/api/admin/users/${user.id}/reset-password`, { data: { newPassword: 'Zurueckgesetzt-Pass-7' } }), 'reset password');
  const api = await apiLogin(user.userName, 'Zurueckgesetzt-Pass-7');
  const status = await ok<{ user: { mustChangePassword: boolean } }>(await api.get('/api/auth/status'), 'status');
  expect(status.user.mustChangePassword).toBe(true);
  await api.dispose();
  await admin.dispose();
});
