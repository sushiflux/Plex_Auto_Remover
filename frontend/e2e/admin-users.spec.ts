import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { adminApi, apiLogin, authStatus, createTwoFactorUser, createUser, newApi, ok } from './helpers/api';
import { takeSignIn } from './helpers/budget';
import { ADMIN, START_PASSWORD } from './helpers/env';
import { field, fill, notices, typeInto } from './helpers/ui';

/** User administration (matrix of roles, dialogs for every destructive action, locks with reasons) and the activity log. */
test.use({ signedIn: 'admin' });

const row = (page: Page, name: string) => page.getByTestId(`user-row-${name}`);

async function tooltipOf(page: Page, target: import('@playwright/test').Locator): Promise<string> {
  await target.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  return tip.innerText();
}

test.describe('the matrix', () => {
  test('"Benutzer" is the first and default tab, the activity log the last', async ({ page, T }) => {
    await page.goto('/?tab=admin');
    const tabs = page.getByRole('tab');
    await expect(tabs.first()).toHaveText(T.admin.tabs.users);
    await expect(tabs.last()).toHaveText(T.admin.tabs.activity);
    await expect(page.getByRole('tab', { name: T.admin.tabs.users, exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  test('the own row is locked where it would cut off the branch the admin sits on, each lock names its reason', async ({ page, T }) => {
    await page.goto('/?tab=admin');
    const me = row(page, ADMIN.userName);
    await expect(me).toContainText(T.users.you);
    await expect(me.getByRole('radio', { name: fill(T.users.roleCell, { name: ADMIN.userName, role: T.users.colAdmin }) })).toHaveAttribute('aria-checked', 'true');
    const viewerCell = me.getByRole('radio', { name: fill(T.users.roleCell, { name: ADMIN.userName, role: T.users.colViewer }) });
    expect(await tooltipOf(page, viewerCell)).toContain(T.users.lockSelfRole);
    expect(await tooltipOf(page, page.getByTestId(`delete-${ADMIN.userName}`))).toContain(T.users.lockSelfDelete);
    expect(await tooltipOf(page, page.getByTestId(`disable-${ADMIN.userName}`))).toContain(T.users.lockSelfDisable);
    expect(await tooltipOf(page, page.getByTestId(`pw-${ADMIN.userName}`))).toContain(T.users.lockSelfResetPw);
    expect(await tooltipOf(page, page.getByTestId(`2fa-${ADMIN.userName}`))).toContain(T.users.lockSelfReset2fa);
    // a locked control does nothing
    await page.getByTestId(`delete-${ADMIN.userName}`).click({ force: true });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(page.url()).not.toContain('dialog=');
  });

  test('the server refuses what the locks forbid, whatever the UI does', async () => {
    const api = await adminApi();
    const me = (await ok<Array<{ id: number; userName: string }>>(await api.get('/api/admin/users'), 'users')).find((u) => u.userName === ADMIN.userName)!;
    for (const [call, code] of [
      [() => api.put(`/api/admin/users/${me.id}`, { data: { role: 'viewer' } }), 'cannot_demote_self'],
      [() => api.put(`/api/admin/users/${me.id}`, { data: { disabled: true } }), 'cannot_disable_self'],
      [() => api.delete(`/api/admin/users/${me.id}`), 'cannot_delete_self'],
    ] as const) {
      const res = await call();
      expect(res.status()).toBe(409);
      expect((await res.json()).code).toBe(code);
    }
    await api.dispose();
  });

  test('create a user in the dialog: it appears with its obligation, the creation is logged', async ({ page, T }) => {
    const name = `e2e-new-${Date.now().toString(36).slice(-5)}`;
    await page.goto('/?tab=admin');
    await page.getByRole('button', { name: T.users.create, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: T.users.createTitle });
    await typeInto(field(dialog, T.auth.userName), name);
    await typeInto(field(dialog, T.users.initialPassword), START_PASSWORD);
    await typeInto(field(dialog, T.users.repeatInitialPassword), START_PASSWORD);
    await dialog.getByRole('button', { name: T.users.roleAdmin, exact: true }).click();
    await dialog.getByRole('button', { name: T.users.createAction, exact: true }).click();
    await expect(notices(page)).toContainText(fill(T.users.createdDone, { name }));
    await expect(dialog).toHaveCount(0);
    expect(page.url()).not.toContain('dialog=');
    await expect(row(page, name)).toContainText(T.users.statusMustChange);
    await expect(row(page, name).getByRole('radio', { name: fill(T.users.roleCell, { name, role: T.users.colAdmin }) })).toHaveAttribute('aria-checked', 'true');
    // clean up through the same screen
    await page.getByTestId(`delete-${name}`).click();
    await page.getByRole('alertdialog').getByRole('button', { name: T.users.deleteAction }).click();
    await expect(row(page, name)).toHaveCount(0);
  });

  test('changing a role is immediate and can be taken back', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-role');
    await admin.dispose();
    await page.goto('/?tab=admin');
    const r = row(page, user.userName);
    const cell = (role: string) => r.getByRole('radio', { name: fill(T.users.roleCell, { name: user.userName, role }) });
    await cell(T.users.colAdmin).click();
    await expect(cell(T.users.colAdmin)).toHaveAttribute('aria-checked', 'true');
    await cell(T.users.colViewer).click();
    await expect(cell(T.users.colViewer)).toHaveAttribute('aria-checked', 'true');
  });

  test('disable and enable: the dialog says what happens, focus is on "Cancel", Esc cancels, the chip shows the state', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-off');
    await admin.dispose();
    await page.goto('/?tab=admin');
    await page.getByTestId(`disable-${user.userName}`).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(fill(T.users.disableText, { name: user.userName }));
    await expect(dialog.getByRole('button', { name: T.users.cancel })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(row(page, user.userName)).not.toContainText(T.users.statusDisabled);

    await page.getByTestId(`disable-${user.userName}`).click();
    await dialog.getByRole('button', { name: T.users.disableAction }).click();
    await expect(row(page, user.userName)).toContainText(T.users.statusDisabled);
    // a disabled account cannot sign in
    await takeSignIn(user.userName);
    const api = await newApi();
    const res = await api.post('/api/auth/login', { data: { userName: user.userName, password: START_PASSWORD } });
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe('account_disabled');
    await api.dispose();

    await page.getByTestId(`enable-${user.userName}`).click();
    await expect(row(page, user.userName)).not.toContainText(T.users.statusDisabled);
  });

  test('delete: the dialog names the consequences, Esc cancels, confirming removes the row', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-del');
    await admin.dispose();
    await page.goto('/?tab=admin');
    await page.getByTestId(`delete-${user.userName}`).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(fill(T.users.deleteText, { name: user.userName }));
    await expect(dialog.getByRole('button', { name: T.users.cancel })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(row(page, user.userName)).toBeVisible();
    await page.getByTestId(`delete-${user.userName}`).click();
    await dialog.getByRole('button', { name: T.users.deleteAction }).click();
    await expect(notices(page)).toContainText(fill(T.users.deleteDone, { name: user.userName }));
    await expect(row(page, user.userName)).toHaveCount(0);
  });

  test('resetting the password ends the sessions and demands a new one at the next sign-in', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-rpw');
    await admin.dispose();
    await page.goto('/?tab=admin');
    await page.getByTestId(`pw-${user.userName}`).click();
    const dialog = page.getByRole('alertdialog');
    await typeInto(field(dialog, T.users.newPassword), 'Zurueckgesetzt-Pass-7');
    await typeInto(field(dialog, T.account.repeatPassword), 'Zurueckgesetzt-Pass-7');
    await dialog.getByRole('button', { name: T.users.resetPwAction }).click();
    await expect(notices(page)).toContainText(fill(T.users.resetPwDone, { name: user.userName }));
    const api = await apiLogin(user.userName, 'Zurueckgesetzt-Pass-7');
    expect((await authStatus(api)).user?.mustChangePassword).toBe(true);
    await api.dispose();
  });

  test('resetting two-factor removes the authenticator and the recovery codes', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createTwoFactorUser(admin, 'viewer');
    await page.goto('/?tab=admin');
    await expect(row(page, user.userName)).toContainText(T.users.tfaOn);
    await page.getByTestId(`2fa-${user.userName}`).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(fill(T.users.reset2faText, { name: user.userName }));
    await dialog.getByRole('button', { name: T.users.reset2faAction }).click();
    await expect(notices(page)).toContainText(fill(T.users.reset2faDone, { name: user.userName }));
    await expect(row(page, user.userName)).toContainText(T.users.tfaOff);
    const list = await ok<Array<{ userName: string; twoFactorEnabled: boolean }>>(await admin.get('/api/admin/users'), 'users');
    expect(list.find((u) => u.userName === user.userName)?.twoFactorEnabled).toBe(false);
    // the session of that user ended with the reset
    expect((await user.api.get('/api/dashboard')).status()).toBe(401);
    await admin.dispose();
  });
});

test.describe('activity log', () => {
  const log = (page: Page) => page.getByTestId('activity-table');

  test('entries are written in the UI language, filters live in the address, details unfold, nothing can be edited', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-act');
    await admin.dispose();
    await page.goto('/?tab=admin&section=activity');
    await expect(log(page)).toContainText(fill(T.activity.actions.user_created, { target: user.userName, role: T.activity.values.viewer }));
    // no raw action codes as text of an entry
    expect(await log(page).locator('.break-words').allInnerTexts().then((a) => a.join(' '))).not.toMatch(/\b(user_created|login_succeeded|settings_changed)\b/);

    await page.getByRole('combobox', { name: T.activity.action }).selectOption('user_created');
    await expect(page.locator('[data-testid^=activity-]:not([data-testid=activity-table])').first()).toBeVisible();
    await expect(page.locator('[data-testid=activity-login_succeeded]')).toHaveCount(0);
    expect(page.url()).toContain('action=user_created');

    const first = page.locator('[data-testid=activity-user_created]').first();
    await first.getByRole('button', { name: T.activity.detailsToggle }).click();
    await expect(first).toContainText(T.activity.ip);
    await expect(first).toContainText(user.userName);

    await page.getByRole('combobox', { name: T.activity.user }).selectOption(user.userName).catch(() => undefined);
    // read-only: the page offers no way to edit or delete, and the API has no such route
    await expect(page.getByRole('button', { name: /löschen|delete|bearbeiten|edit/i })).toHaveCount(0);
    await expect(page.getByText(T.activity.note)).toBeVisible();
    const api = await adminApi();
    for (const call of [() => api.delete('/api/admin/activity/1'), () => api.put('/api/admin/activity/1', { data: {} }), () => api.post('/api/admin/activity', { data: {} })]) {
      expect([404, 405]).toContain((await call()).status());
    }
    await api.dispose();
  });

  test('a failed sign-in is logged with the submitted name and the streak', async ({ page }) => {
    await takeSignIn();
    const api = await newApi();
    const res = await api.post('/api/auth/login', { data: { userName: 'nobody-by-that-name', password: 'Irgendwas-123456' } });
    expect(res.status()).toBe(401);
    await api.dispose();
    await page.goto('/?tab=admin&section=activity&action=login_failed');
    await expect(log(page)).toContainText('nobody-by-that-name');
  });
});

