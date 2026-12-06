import type { Page } from '@playwright/test';
import { test, expect, type Strings } from './fixtures';
import { adminApi, apiLogin, ensureAdminState, createActiveUser, createUser, newApi, ok } from './helpers/api';
import { takeAccountCheck, takeSignIn } from './helpers/budget';
import { ADMIN, START_PASSWORD, USER_PASSWORD } from './helpers/env';
import { totp } from './helpers/totp';
import { expectLoginScreen, expectSignedIn, field, fill, notices, openUserMenuItem, uiSignIn, uiSubmitCode } from './helpers/ui';

const signOut = async (page: Page, T: Strings) => {
  await page.getByTestId('user-area').getByRole('button', { name: T.auth.signOut }).click();
  await expectLoginScreen(page, T);
};

test.describe('sign-in and sign-out', () => {
  test('signing in returns to the requested view, signing out keeps the address', async ({ page, T }) => {
    await ensureAdminState();
    await page.goto('/?tab=candidates');
    await expectLoginScreen(page, T);
    await uiSignIn(page, T, ADMIN.userName, ADMIN.password);
    await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toBeVisible();
    expect(page.url()).toContain('tab=candidates');
    await expectSignedIn(page, ADMIN.userName);

    await signOut(page, T);
    expect(page.url()).toContain('tab=candidates');
    // the access cookie is gone: the protected API answers 401 now
    const status = await page.evaluate(() => fetch('/api/candidates').then((r) => r.status));
    expect(status).toBe(401);
  });

  test('a wrong password is answered once at the password field and disappears when the field is edited', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-badpw');
    await admin.dispose();
    await page.goto('/');
    await uiSignIn(page, T, user.userName, 'Falsches-Passwort-1');
    await expect(page.getByText(T.auth.badCredentials)).toBeVisible();
    await expect(field(page, T.auth.password)).toHaveAttribute('aria-invalid', 'true');
    // the message names neither the user nor the password as the culprit and is not a floating notice
    await expect(notices(page).getByRole('alert')).toHaveCount(0);
    await field(page, T.auth.password).pressSequentially('x');
    await expect(page.getByText(T.auth.badCredentials)).toHaveCount(0);
    await expect(field(page, T.auth.password)).toHaveAttribute('aria-invalid', 'false');
  });

  test('the sign-in button stays inert until both fields have text', async ({ page, T }) => {
    await page.goto('/');
    const button = page.getByRole('button', { name: T.auth.signIn, exact: true });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await field(page, T.auth.userName).pressSequentially('someone');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await field(page, T.auth.password).pressSequentially('x');
    await expect(button).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('an account whose password was set by an administrator must choose its own before anything else', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-force');
    await admin.dispose();
    await page.goto('/?tab=candidates');
    await uiSignIn(page, T, user.userName, START_PASSWORD);
    await expect(page.getByRole('heading', { name: T.auth.mustChangeTitle })).toBeVisible();

    // the server refuses everything else meanwhile
    const blocked = await page.evaluate(() => fetch('/api/candidates').then(async (r) => ({ status: r.status, code: (await r.json()).code })));
    expect(blocked).toEqual({ status: 403, code: 'password_change_required' });

    await field(page, T.account.currentPassword).fill('Nicht-das-Passwort-1');
    await field(page, T.account.newPassword).fill(USER_PASSWORD);
    await field(page, T.account.repeatPassword).fill(USER_PASSWORD);
    await takeAccountCheck(user.userName);
    await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
    await expect(page.getByText(T.account.badCurrent)).toBeVisible();

    await field(page, T.account.currentPassword).fill(START_PASSWORD);
    await expect(page.getByText(T.account.badCurrent)).toHaveCount(0);
    await takeAccountCheck(user.userName);
    await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
    await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toBeVisible();
    expect(page.url()).toContain('tab=candidates');
  });
});

test.describe('two-factor sign-in', () => {
  test('set up in the account with a computed code, then sign in with the app code and with a recovery code', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-tfa');
    await admin.dispose();
    const { page } = await newSession({ state: user.state });

    // ---- set up
    await page.goto('/?tab=account&section=2fa');
    await page.getByRole('button', { name: T.account.tfaStart }).click();
    const secret = (await page.getByTestId('tfa-secret').innerText()).replace(/\s/g, '');
    expect(secret.length).toBeGreaterThanOrEqual(16);
    await expect(page.locator('.qr svg')).toBeVisible();
    const code = field(page, T.account.codeLabel);
    await code.pressSequentially('48');
    await expect(code).toHaveAttribute('aria-invalid', 'false'); // unfinished is calm
    await code.pressSequentially('a');
    await expect(page.getByText(fill(T.account.rules.codeDigits, { char: 'a' }))).toBeVisible();
    await code.fill('000000');
    await takeAccountCheck(user.userName);
    await page.getByRole('button', { name: T.account.tfaActivate }).click();
    await expect(page.getByText(T.account.badCode)).toBeVisible();
    await code.fill(totp(secret));
    await expect(page.getByText(T.account.badCode)).toHaveCount(0);
    await takeAccountCheck(user.userName);
    await page.getByRole('button', { name: T.account.tfaActivate }).click();
    await expect(page.getByTestId('recovery-codes').locator('span')).toHaveCount(10);
    await expect(page.getByText(T.account.codesWarn)).toBeVisible();
    const recovery = await page.getByTestId('recovery-codes').locator('span').allInnerTexts();
    await page.getByRole('button', { name: T.account.codesDone }).click();
    await expect(page.getByText(fill(T.account.recoveryRemaining, { n: 10 }))).toBeVisible();

    // ---- sign out, password, then the app code (one step later: the setup used up the current one)
    await signOut(page, T);
    await uiSignIn(page, T, user.userName, user.password);
    await expect(page.getByRole('heading', { name: T.auth.twoFactorTitle })).toBeVisible();
    const step = field(page, T.auth.code);
    await step.pressSequentially('48');
    await expect(page.getByText(fill(T.auth.digitsProgress, { have: 2, total: 6 }))).toBeVisible();
    await expect(step).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByRole('button', { name: T.auth.confirm, exact: true })).toHaveAttribute('aria-disabled', 'true');
    await step.pressSequentially('a');
    await expect(page.getByText(fill(T.account.rules.codeDigits, { char: 'a' }))).toBeVisible();
    // F5 keeps the code step (the password was right a moment ago)
    await page.reload();
    await expect(page.getByRole('heading', { name: T.auth.twoFactorTitle })).toBeVisible();
    await uiSubmitCode(page, T, user.userName, '000000');
    await expect(page.getByText(T.auth.badCode)).toBeVisible();
    await uiSubmitCode(page, T, user.userName, totp(secret, 1));
    await expect(page.getByRole('heading', { name: T.account.title, level: 1 })).toBeVisible();
    expect(page.url()).toContain('section=2fa');

    // ---- sign out, password, recovery code
    await signOut(page, T);
    await uiSignIn(page, T, user.userName, user.password);
    await page.getByRole('button', { name: T.auth.useRecovery }).click();
    const rc = field(page, T.auth.recoveryLabel);
    await rc.pressSequentially('abc');
    await expect(rc).toHaveAttribute('aria-invalid', 'false');
    await expect(rc).toHaveValue('ABC');
    await rc.fill('');
    await rc.pressSequentially('ZZZZZ-ZZZZZ');
    await takeSignIn(user.userName);
    await page.getByRole('button', { name: T.auth.confirm, exact: true }).click();
    await expect(page.getByText(T.auth.badRecovery)).toBeVisible();
    await rc.fill(recovery[0]);
    await takeSignIn(user.userName);
    await page.getByRole('button', { name: T.auth.confirm, exact: true }).click();
    await expect(page.getByRole('heading', { name: T.account.title, level: 1 })).toBeVisible();
    await expect(page.getByText(fill(T.account.recoveryRemaining, { n: 9 }))).toBeVisible();

    // a recovery code works only once
    await signOut(page, T);
    await uiSignIn(page, T, user.userName, user.password);
    await page.getByRole('button', { name: T.auth.useRecovery }).click();
    await rc.fill(recovery[0]);
    await takeSignIn(user.userName);
    await page.getByRole('button', { name: T.auth.confirm, exact: true }).click();
    await expect(page.getByText(T.auth.badRecovery)).toBeVisible();
  });
});

test.describe('session handling', () => {
  test('an expired access ticket is renewed silently and the request repeated, no sign-in screen', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-expire');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=candidates');
    await expectSignedIn(page, user.userName);

    await context.clearCookies({ name: 'par_at' });
    const refreshed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/refresh' && r.status() === 200);
    // opening the two-factor section asks the API for the account data: 401, refresh, repeat
    await openUserMenuItem(page, T.auth.twoFactor);
    await refreshed;
    await expect(page.getByRole('heading', { name: T.account.title, level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: T.account.tfaTitle })).toBeVisible();
    await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toHaveCount(0);
    const cookies = await context.cookies();
    expect(cookies.some((c) => c.name === 'par_at')).toBe(true);
  });

  test('after a reload with an expired access ticket the session is renewed before the sign-in would show', async ({ newSession }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-reload');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=whitelist');
    await expectSignedIn(page, user.userName);
    await context.clearCookies({ name: 'par_at' });
    await page.reload();
    await expectSignedIn(page, user.userName);
    expect(page.url()).toContain('tab=whitelist');
  });

  test('when the session cannot be renewed the sign-in shows, says why, keeps the address, and signing in returns to it', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-lost');
    await admin.dispose();
    const { page, context } = await newSession({ state: user.state });
    await page.goto('/?tab=logs');
    await expectSignedIn(page, user.userName);

    await context.clearCookies();
    await openUserMenuItem(page, T.auth.twoFactor);
    await expectLoginScreen(page, T);
    await expect(page.getByText(T.auth.sessionEnded)).toBeVisible();
    expect(page.url()).toContain('tab=account');

    await uiSignIn(page, T, user.userName, user.password);
    await expect(page.getByRole('heading', { name: T.account.title, level: 1 })).toBeVisible();
  });

  test('a rotated refresh token that is presented again ends the whole sign-in and is logged', async () => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-reuse');
    const stolen = await user.api.storageState(); // the token before its first rotation
    // a legitimate refresh rotates the token
    await ok(await user.api.post('/api/auth/refresh'), 'refresh');
    // the old token comes back (outside the 5 s race window): theft is assumed
    // (within the 5 s grace window the server only answers 409 refresh_superseded, so poll until it decides)
    const thief = await newApi(stolen);
    const seen: string[] = [];
    try {
      await expect.poll(async () => { const r = await thief.post('/api/auth/refresh'); seen.push(r.status() + ' ' + (await r.text()).slice(0, 60)); return r.status(); }, { intervals: [500, 1000], timeout: 15_000 }).toBe(401);
    } catch (e) {
      throw new Error(String(e) + ' -- answers seen: ' + seen.join(' | '));
    }
    // the legitimate holder lost the session too
    const after = await user.api.post('/api/auth/refresh');
    expect(after.status()).toBe(401);
    const log = await ok<{ items: Array<{ action: string; userName: string }> }>(
      await admin.get(`/api/admin/activity?userName=${encodeURIComponent(user.userName)}&action=refresh_token_reuse`),
      'activity log',
    );
    expect(log.items.length).toBeGreaterThanOrEqual(1);
    await thief.dispose();
    await admin.dispose();
  });
});

test.describe('the account menu', () => {
  test('own account entries open their tabs and the address follows', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-menu');
    await admin.dispose();
    const { page } = await newSession({ state: user.state });
    await page.goto('/');
    await openUserMenuItem(page, T.auth.twoFactor);
    await expect(page.getByRole('heading', { name: T.account.title, level: 1 })).toBeVisible();
    expect(page.url()).toContain('tab=account');
    expect(page.url()).toContain('section=2fa');
    await openUserMenuItem(page, T.auth.look);
    expect(page.url()).toContain('section=look');
    await page.getByTestId('user-area').locator('.ug-name').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('changing the own password ends the other sessions and keeps this one', async ({ newSession, T }) => {
    const admin = await adminApi();
    const user = await createActiveUser(admin, 'viewer', 'e2e-pwchange');
    await admin.dispose();
    const { page } = await newSession({ state: user.state });
    const other = await apiLogin(user.userName, user.password); // a second device
    await page.goto('/?tab=account');
    await field(page, T.account.currentPassword).fill(user.password);
    await field(page, T.account.newPassword).fill('Anderes-Passwort-2028');
    await field(page, T.account.repeatPassword).fill('Anderes-Passwort-2028');
    await takeAccountCheck(user.userName);
    await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
    await expect(page.getByText(T.account.passwordChanged)).toBeVisible();
    await expectSignedIn(page, user.userName);
    // the security stamp changed: the other device is signed out at its next request
    await expect.poll(async () => (await other.get('/api/dashboard')).status()).toBe(401);
    await other.dispose();
  });
});
