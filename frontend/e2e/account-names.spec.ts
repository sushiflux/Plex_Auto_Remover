import type { Route } from '@playwright/test';
import { test, expect } from './fixtures';
import { adminApi, newApi } from './helpers/api';
import { field, fill, typeInto } from './helpers/ui';

/**
 * The user name "System" (any capitalisation) is reserved: in the activity log it stands for the automatic actions of the
 * schedule. The server publishes the list as `userNameRules.reserved`; the forms refuse it while typing, the server
 * refuses it again with 400 user_name_reserved at the field `userName`.
 */
test.use({ signedIn: 'admin' });

test.describe('create user dialog', () => {
  test('the reserved name is refused on each key press, in every capitalisation, and the form is not sent', async ({ page, T }) => {
    await page.goto('/?tab=admin&dialog=create');
    const dialog = page.getByRole('dialog', { name: T.users.createTitle });
    const name = field(dialog, T.auth.userName);
    const posts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/admin/users')) posts.push(r.url());
    });
    for (const typed of ['System', 'system', 'SYSTEM', 'sYsTeM']) {
      await name.fill('');
      await name.pressSequentially(typed);
      await expect(dialog.getByText(fill(T.account.rules.userNameReserved, { name: typed }))).toBeVisible();
      await expect(name).toHaveAttribute('aria-invalid', 'true');
    }
    // a name that merely starts with it is fine
    await name.fill('');
    await name.pressSequentially('system-ops');
    await expect(name).toHaveAttribute('aria-invalid', 'false');
    await expect(dialog.locator('[data-invalid] .hint.err')).toHaveCount(0);

    await typeInto(name, 'System');
    await typeInto(field(dialog, T.users.initialPassword), 'Gueltiges-Passwort-1');
    await typeInto(field(dialog, T.users.repeatInitialPassword), 'Gueltiges-Passwort-1');
    await dialog.getByRole('button', { name: T.users.createAction, exact: true }).click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(posts, 'nothing is sent while the name is red').toEqual([]);
  });

  test('when the page does not know the reservation, the server answers at the name field and the answer goes away on typing', async ({ page, T }) => {
    // the status call without the "reserved" list: the form cannot refuse by itself, only the server can
    await page.route('**/api/auth/status', async (route: Route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.userNameRules) delete body.userNameRules.reserved;
      await route.fulfill({ response, json: body });
    });
    await page.goto('/?tab=admin&dialog=create');
    const dialog = page.getByRole('dialog', { name: T.users.createTitle });
    const name = field(dialog, T.auth.userName);
    await typeInto(name, 'System');
    await expect(name).toHaveAttribute('aria-invalid', 'false');
    await typeInto(field(dialog, T.users.initialPassword), 'Gueltiges-Passwort-1');
    await typeInto(field(dialog, T.users.repeatInitialPassword), 'Gueltiges-Passwort-1');
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/admin/users'));
    await dialog.getByRole('button', { name: T.users.createAction, exact: true }).click();
    const res = await answer;
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'user_name_reserved', field: 'userName' });

    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.locator('[data-invalid] .hint.err').first()).toContainText('System');
    await expect(page.getByTestId('notice-layer').getByRole('alert')).toHaveCount(0); // answered at the field, not as a floating notice
    await name.pressSequentially('x');
    await expect(dialog.locator('.hint.err')).toHaveCount(0);
  });
});

test.describe('server', () => {
  test('refuses the reserved name for new users in every capitalisation, with the field named', async () => {
    const api = await adminApi();
    for (const userName of ['system', 'System', 'SYSTEM']) {
      const res = await api.post('/api/admin/users', { data: { userName, role: 'viewer', initialPassword: 'Gueltiges-Passwort-1' } });
      expect(res.status(), userName).toBe(400);
      expect(await res.json(), userName).toMatchObject({ code: 'user_name_reserved', field: 'userName', params: { userName } });
    }
    const list = await (await api.get('/api/admin/users')).json();
    expect(list.map((u: { userName: string }) => u.userName.toLowerCase())).not.toContain('system');
    await api.dispose();
  });

  test('the status call publishes the reserved list and every other rule value', async () => {
    const api = await newApi();
    const status = await (await api.get('/api/auth/status')).json();
    expect(status.userNameRules.reserved.map((n: string) => n.toLowerCase())).toContain('system');
    expect(status.userNameRules).toMatchObject({ minLength: 3, maxLength: 32 });
    await api.dispose();
  });
});
