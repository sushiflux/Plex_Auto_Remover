import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, type Strings } from './fixtures';
import { adminApi, createActiveUser, createTwoFactorUser, createUser, newApi, ok } from './helpers/api';
import { takeAccountCheck } from './helpers/budget';
import { ADMIN_STATE_FILE, START_PASSWORD, USER_PASSWORD } from './helpers/env';
import { totp } from './helpers/totp';
import { field, notices, openUserMenuItem, uiSignIn } from './helpers/ui';

/**
 * Instance-wide two-factor enforcement. While it is on, every account without two-factor (the suite's own administrator
 * too) is refused with 403 two_factor_setup_required, so this file runs LAST and afterAll turns the enforcement off again
 * whatever happened. While it is on only accounts created in this file are used.
 */
test.describe.configure({ mode: 'serial' });

let tfaApi: APIRequestContext | undefined;
let tfaState: Awaited<ReturnType<APIRequestContext['storageState']>> | undefined;

test.beforeAll(async () => {
  const admin = await adminApi();
  const tfaAdmin = await createTwoFactorUser(admin, 'admin');
  tfaApi = tfaAdmin.api;
  tfaState = tfaAdmin.state;
  await admin.dispose();
});

test.afterAll(async () => {
  if (tfaApi) await tfaApi.put('/api/admin/security', { data: { enforce2Fa: false } });
  const check = await newApi(ADMIN_STATE_FILE);
  expect((await check.get('/api/dashboard')).status(), 'the suite administrator works again after the enforcement is off').toBe(200);
  await check.dispose();
});

const setEnforce = async (on: boolean) => ok(await tfaApi!.put('/api/admin/security', { data: { enforce2Fa: on } }), `enforce ${on}`);

/** The forced setup screen: start, wrong code answered at the field, right code, recovery codes, "saved". */
async function setUpTwoFactorOnForcedScreen(page: Page, T: Strings, userName: string): Promise<void> {
  await page.getByRole('button', { name: T.account.tfaStart }).click();
  const secret = (await page.getByTestId('tfa-secret').innerText()).replace(/\s/g, '');
  const code = field(page, T.account.codeLabel);
  await code.fill('000000');
  await takeAccountCheck(userName);
  await page.getByRole('button', { name: T.account.tfaActivate }).click();
  await expect(page.getByText(T.account.badCode)).toBeVisible();
  await code.fill(totp(secret));
  await expect(page.getByText(T.account.badCode)).toHaveCount(0);
  await takeAccountCheck(userName);
  await page.getByRole('button', { name: T.account.tfaActivate }).click();
  await expect(page.getByTestId('recovery-codes').locator('span')).toHaveCount(10);
  await page.getByRole('button', { name: T.account.codesDone }).click();
}

test.describe('an administrator without two-factor', () => {
  test.use({ signedIn: 'admin' });

  test('cannot switch the enforcement on; the answer is a complete, copyable error', async ({ page, T }) => {
    await page.goto('/?tab=admin');
    await page.getByRole('switch', { name: T.users.enforceTitle }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: T.users.enforceConfirmAction }).click();
    const banner = notices(page).getByRole('alert');
    await expect(banner).toContainText('two_factor_required_for_enforce');
    await banner.getByRole('button', { name: T.common.details }).click();
    await expect(banner).toContainText('Zwei-Faktor');
    await expect(page.getByRole('switch', { name: T.users.enforceTitle })).toHaveAttribute('aria-checked', 'false');
  });
});

test('an administrator with two-factor switches it on and off in the UI, asked by our own dialog', async ({ newSession, T }) => {
  const { page } = await newSession({ state: tfaState });
  await page.goto('/?tab=admin');
  const toggle = page.getByRole('switch', { name: T.users.enforceTitle });
  await toggle.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(T.users.enforceConfirmText);
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await dialog.getByRole('button', { name: T.users.enforceConfirmAction }).click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(notices(page)).toContainText(/müssen Zwei-Faktor einrichten/);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(notices(page)).toContainText(T.users.enforceOffDone);
});

test('a running session without two-factor is switched to the setup screen when the server starts demanding it', async ({ newSession, T }) => {
  const runner = await createActiveUser(tfaApi!, 'viewer', 'e2e-run');
  const { page } = await newSession({ state: runner.state });
  await page.goto('/?tab=whitelist');
  await expect(page.getByTestId('user-area')).toContainText(runner.userName);

  await setEnforce(true);
  // the next request of the running page is answered 403 two_factor_setup_required: the app switches to the setup screen
  await openUserMenuItem(page, T.auth.twoFactor);
  await expect(page.getByRole('heading', { name: T.auth.mustSetup2faTitle })).toBeVisible();
  await expect(page.getByTestId('user-area')).toHaveCount(0);

  await setUpTwoFactorOnForcedScreen(page, T, runner.userName);
  await expect(page.getByTestId('user-area')).toContainText(runner.userName);
  expect(page.url()).toContain('tab=account');
});

test('an account created while it is on changes its password and sets up two-factor before anything else; it cannot be switched off by the user', async ({ page, T }) => {
  await setEnforce(true);
  const created = await createUser(tfaApi!, 'viewer', 'e2e-forced');
  expect(created).toMatchObject({ mustChangePassword: true, mustSetup2Fa: true });
  await page.goto('/?tab=candidates');
  await uiSignIn(page, T, created.userName, START_PASSWORD);
  await expect(page.getByRole('heading', { name: T.auth.mustChangeTitle })).toBeVisible();
  await field(page, T.account.currentPassword).fill(START_PASSWORD);
  await field(page, T.account.newPassword).fill(USER_PASSWORD);
  await field(page, T.account.repeatPassword).fill(USER_PASSWORD);
  await takeAccountCheck(created.userName);
  await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
  await expect(page.getByRole('heading', { name: T.auth.mustSetup2faTitle })).toBeVisible();

  await setUpTwoFactorOnForcedScreen(page, T, created.userName);
  await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toBeVisible();
  expect(page.url()).toContain('tab=candidates');

  await openUserMenuItem(page, T.auth.twoFactor);
  const disable = page.getByRole('button', { name: T.account.disable });
  await expect(disable).toHaveAttribute('aria-disabled', 'true');
  await disable.hover();
  await expect(page.getByRole('tooltip')).toContainText(T.account.enforcedReason);
});

test('the suite administrator (no two-factor) is refused by the server while it is on', async () => {
  await setEnforce(true);
  const api = await newApi(ADMIN_STATE_FILE);
  const res = await api.get('/api/dashboard');
  expect(res.status()).toBe(403);
  expect((await res.json()).code).toBe('two_factor_setup_required');
  await api.dispose();
});
