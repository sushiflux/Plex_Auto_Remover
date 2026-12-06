import { test, expect } from './fixtures';
import { adminApi, apiLogin, createTwoFactorUser, createUser, newApi } from './helpers/api';
import { takeAccountCheck, takeSignIn } from './helpers/budget';
import { START_PASSWORD, WIDTHS, type Lang, type WidthName } from './helpers/env';
import { expectScreenUnmoved, settledBoxes } from './helpers/layout';
import { field, fill } from './helpers/ui';

/**
 * "Nothing moves" on the sign-in screens: position and size of every layout element before and after each kind of
 * message (rule messages, progress, server answers), in German and English, desktop and 375 px wide.
 */
const COMBOS: Array<{ lang: Lang; width: WidthName }> = [
  { lang: 'de', width: 'desktop' },
  { lang: 'de', width: 'narrow' },
  { lang: 'en', width: 'desktop' },
  { lang: 'en', width: 'narrow' },
];

for (const { lang, width } of COMBOS) {
  test.describe(`sign-in screens (${lang}, ${width})`, () => {
    test.use({ lang, viewport: WIDTHS[width] });

    test('login: a wrong password and editing it again move nothing', async ({ page, T }) => {
      const admin = await adminApi();
      const user = await createUser(admin, 'viewer', 'e2e-lay');
      await admin.dispose();
      await page.goto('/');
      await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
      const before = await settledBoxes(page);
      await field(page, T.auth.userName).fill(user.userName);
      await field(page, T.auth.password).fill('Falsches-Passwort-1');
      const filled = await settledBoxes(page);
      expectScreenUnmoved(before, filled, 'the sign-in form is filled in');
      await takeSignIn(user.userName);
      await page.getByRole('button', { name: T.auth.signIn, exact: true }).click();
      await expect(page.getByText(T.auth.badCredentials)).toBeVisible();
      expectScreenUnmoved(filled, await settledBoxes(page), 'the sign-in answers "wrong password"');
      await field(page, T.auth.password).pressSequentially('x');
      await expect(page.getByText(T.auth.badCredentials)).toHaveCount(0);
      expectScreenUnmoved(filled, await settledBoxes(page), 'the wrong-password message goes away');
    });

    test('forced password change: rule messages, repeat and the server answer move nothing', async ({ newSession, T }) => {
      const admin = await adminApi();
      const user = await createUser(admin, 'viewer', 'e2e-lfp');
      await admin.dispose();
      const api = await apiLogin(user.userName, START_PASSWORD);
      const { page } = await newSession({ state: await api.storageState(), lang, viewport: WIDTHS[width] });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: T.auth.mustChangeTitle })).toBeVisible();
      const before = await settledBoxes(page);

      await field(page, T.account.currentPassword).pressSequentially('x');
      await field(page, T.account.newPassword).pressSequentially('abc');
      await field(page, T.account.repeatPassword).pressSequentially('zz');
      await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
      await expect(page.getByText(fill(T.account.rules.minLength, { min: 10, n: 3 }))).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'rule messages and the mismatch show');

      // empty current password after typing: required
      await field(page, T.account.currentPassword).fill('');
      await expect(page.getByText(T.validation.required).first()).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), '"required" shows');

      // a complete form with a wrong current password: the server answers at the field
      await field(page, T.account.currentPassword).fill('Falsches-Passwort-1');
      await field(page, T.account.newPassword).fill('Gueltiges-Passwort-9');
      await field(page, T.account.repeatPassword).fill('Gueltiges-Passwort-9');
      await expect(page.getByText(T.account.rules.matches)).toBeVisible();
      const complete = await settledBoxes(page);
      expectScreenUnmoved(before, complete, 'every rule is met and the repeat is confirmed');
      await takeAccountCheck(user.userName);
      await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
      await expect(page.getByText(T.account.badCurrent)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'the server says the current password is wrong');
      await api.dispose();
    });
  });
}

test.describe('second factor step', () => {
  test.describe.configure({ mode: 'serial' });
  let pendingState: Awaited<ReturnType<Awaited<ReturnType<typeof newApi>>['storageState']>>;
  let userName = '';

  test.beforeAll(async () => {
    const admin = await adminApi();
    const user = await createTwoFactorUser(admin, 'viewer');
    await admin.dispose();
    userName = user.userName;
    // the password step only: the pending cookie is what the browser holds on the code screen
    await takeSignIn(user.userName);
    const api = await newApi();
    const res = await api.post('/api/auth/login', { data: { userName: user.userName, password: user.password } });
    expect((await res.json()).twoFactorRequired).toBe(true);
    pendingState = await api.storageState();
    await api.dispose();
  });

  for (const { lang, width } of COMBOS) {
    test.describe(`(${lang}, ${width})`, () => {
      test.use({ lang, viewport: WIDTHS[width] });

      test('progress, wrong character and a wrong code move nothing', async ({ newSession, T }) => {
        const { page } = await newSession({ state: pendingState, lang, viewport: WIDTHS[width] });
        // the app remembers "password was right" for five minutes (the server's cookie is invisible to the status call)
        await page.addInitScript(() => window.localStorage.setItem('par-2fa-pending', String(Date.now())));
        await page.goto('/');
        await expect(page.getByRole('heading', { name: T.auth.twoFactorTitle })).toBeVisible();
        const before = await settledBoxes(page);
        const code = field(page, T.auth.code);
        await code.pressSequentially('48');
        await expect(page.getByText(fill(T.auth.digitsProgress, { have: 2, total: 6 }))).toBeVisible();
        expectScreenUnmoved(before, await settledBoxes(page), 'the progress "2 of 6 digits" shows');
        await code.pressSequentially('a');
        await expect(page.getByText(fill(T.account.rules.codeDigits, { char: 'a' }))).toBeVisible();
        expectScreenUnmoved(before, await settledBoxes(page), 'a wrong character shows its error');
        await code.fill('000000');
        await takeSignIn(userName);
        await page.getByRole('button', { name: T.auth.confirm, exact: true }).click();
        await expect(page.getByText(T.auth.badCode)).toBeVisible();
        expectScreenUnmoved(before, await settledBoxes(page), 'the server refuses the code');
        // recovery mode swaps label and input; its own messages move nothing either
        await page.getByRole('button', { name: T.auth.useRecovery }).click();
        const recovery = await settledBoxes(page);
        await field(page, T.auth.recoveryLabel).pressSequentially('abc!');
        await expect(page.getByText(fill(T.account.rules.codeChars, { char: '!' }))).toBeVisible();
        expectScreenUnmoved(recovery, await settledBoxes(page), 'a wrong character in the recovery code shows its error');
      });
    });
  }
});
