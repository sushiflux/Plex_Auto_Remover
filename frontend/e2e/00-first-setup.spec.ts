import fs from 'node:fs';
import { test, expect } from './fixtures';
import { ADMIN, ADMIN_STATE_FILE, SETUP_CODE, STATE_DIR, WIDTHS, type Lang, type WidthName } from './helpers/env';
import { takeSignIn } from './helpers/budget';
import { expectScreenUnmoved, settledBoxes } from './helpers/layout';
import { field, fill, typeInto } from './helpers/ui';

/**
 * First setup of a fresh instance. This file must run first (it sorts first): it consumes the one-time code.
 * The last test keeps the browser session of the new administrator as the session all other specs start from.
 */
const WRONG_CODE = 'AAAA-BBBB-CCCC';

async function toAdminStep(page: import('@playwright/test').Page, T: import('./fixtures').Strings, code: string): Promise<void> {
  await page.goto('/?tab=candidates');
  await expect(page.getByRole('heading', { name: T.auth.setupTitle })).toBeVisible();
  await field(page, T.auth.setupCodeLabel).fill(code);
  await page.getByRole('button', { name: T.auth.next, exact: true }).click();
  await expect(page.getByRole('heading', { name: T.auth.setupAdminTitle })).toBeVisible();
}

test('a fresh instance shows the setup screen with brand panel and version, without copyright', async ({ page, T }) => {
  await page.goto('/?tab=candidates');
  await expect(page.getByRole('heading', { name: T.auth.setupTitle })).toBeVisible();
  await expect(page.locator('.brand .feat')).toHaveCount(5);
  await expect(page.getByTestId('auth-version')).toContainText(/\d/);
  const text = await page.locator('body').innerText();
  expect(text).not.toContain('©');
  expect(text).not.toContain(T.common.madeWith);
});

test('the setup code is checked on every keystroke: half entered is calm, a wrong character is red', async ({ page, T }) => {
  await page.goto('/');
  const code = field(page, T.auth.setupCodeLabel);
  await code.pressSequentially('K7QM-4D');
  // no blur, no click: the progress is visible and the field is not red
  await expect(page.getByText(fill(T.auth.charsProgress, { have: 6, total: 12 }))).toBeVisible();
  await expect(code).toHaveAttribute('aria-invalid', 'false');
  await code.pressSequentially('!');
  await expect(page.getByText(fill(T.account.rules.codeChars, { char: '!' }))).toBeVisible();
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: T.auth.next, exact: true })).toHaveAttribute('aria-disabled', 'true');
});

test('the administrator form checks name, password rules and repeat while typing', async ({ page, T }) => {
  await toAdminStep(page, T, WRONG_CODE);
  const name = field(page, T.auth.userName);
  const password = field(page, T.auth.password);
  const repeat = field(page, T.account.repeatPassword);

  await name.pressSequentially('ab');
  await expect(page.getByText(fill(T.account.rules.userNameShort, { n: 2, min: 3 }))).toBeVisible();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.pressSequentially('c');
  await expect(page.getByText(fill(T.account.rules.userNameShort, { n: 3, min: 3 }))).toHaveCount(0);
  await expect(name).toHaveAttribute('aria-invalid', 'false');
  await name.pressSequentially('!');
  await expect(page.getByText(fill(T.account.rules.userNameChar, { char: '!' }))).toBeVisible();

  await password.pressSequentially('abc');
  await expect(page.getByText(fill(T.account.rules.minLength, { min: 10, n: 3 }))).toBeVisible();
  await expect(page.locator('.rules li.bad')).not.toHaveCount(0);
  await password.fill('');
  await password.pressSequentially('abcdefghij1');
  await expect(page.locator('.rules li.bad')).toHaveCount(0);
  await expect(page.locator('.rules li.ok')).not.toHaveCount(0);

  await repeat.pressSequentially('x');
  await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
  await repeat.fill('');
  await repeat.pressSequentially('abcdefghij1');
  await expect(page.getByText(T.account.rules.matches)).toBeVisible();
  // changing the first field re-checks the repeat
  await password.pressSequentially('2');
  await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
});

test('the reserved name "System" is refused while typing, in every capitalisation', async ({ page, T }) => {
  await toAdminStep(page, T, WRONG_CODE);
  const name = field(page, T.auth.userName);
  for (const typed of ['System', 'SYSTEM', 'system']) {
    await name.fill('');
    await name.pressSequentially(typed);
    await expect(page.getByText(fill(T.account.rules.userNameReserved, { name: typed }))).toBeVisible();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
  }
  await name.fill('');
  await name.pressSequentially('systemadmin');
  await expect(name).toHaveAttribute('aria-invalid', 'false');
});

test('a wrong setup code is answered by the server at the code field', async ({ page, T }) => {
  await toAdminStep(page, T, WRONG_CODE);
  await field(page, T.auth.userName).fill('probe-admin');
  await field(page, T.auth.password).fill('Probe-Passwort-1');
  await field(page, T.account.repeatPassword).fill('Probe-Passwort-1');
  await takeSignIn();
  await page.getByRole('button', { name: T.auth.createAccount, exact: true }).click();
  await expect(page.getByRole('heading', { name: T.auth.setupTitle })).toBeVisible();
  await expect(page.getByText(T.auth.badSetupCode)).toBeVisible();
  // the server answer goes away as soon as the field is edited
  await field(page, T.auth.setupCodeLabel).pressSequentially('X');
  await expect(page.getByText(T.auth.badSetupCode)).toHaveCount(0);
});

const COMBOS: Array<{ lang: Lang; width: WidthName }> = [
  { lang: 'de', width: 'desktop' },
  { lang: 'de', width: 'narrow' },
  { lang: 'en', width: 'desktop' },
  { lang: 'en', width: 'narrow' },
];

for (const { lang, width } of COMBOS) {
  test.describe(`nothing moves on the setup screen (${lang}, ${width})`, () => {
    test.use({ lang, viewport: WIDTHS[width] });

    test('messages in both steps change no position or size', async ({ page, T }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: T.auth.setupTitle })).toBeVisible();
      const code = field(page, T.auth.setupCodeLabel);

      // step 1: empty -> half entered -> wrong character -> complete
      const empty = await settledBoxes(page);
      await code.pressSequentially('K7QM-4D');
      await expect(page.getByText(fill(T.auth.charsProgress, { have: 6, total: 12 }))).toBeVisible();
      expectScreenUnmoved(empty, await settledBoxes(page), 'a half-entered setup code shows its progress');
      await code.pressSequentially('!');
      await expect(page.getByText(fill(T.account.rules.codeChars, { char: '!' }))).toBeVisible();
      expectScreenUnmoved(empty, await settledBoxes(page), 'a wrong character in the setup code shows its error');
      await code.fill(WRONG_CODE);
      await page.getByRole('button', { name: T.auth.next, exact: true }).click();
      await expect(page.getByRole('heading', { name: T.auth.setupAdminTitle })).toBeVisible();

      // step 2: every rule message at once
      const step2 = await settledBoxes(page);
      await field(page, T.auth.userName).pressSequentially('a!');
      await field(page, T.auth.password).pressSequentially('abc');
      await field(page, T.account.repeatPassword).pressSequentially('x');
      await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
      await expect(page.getByText(fill(T.account.rules.userNameChar, { char: '!' }))).toBeVisible();
      expectScreenUnmoved(step2, await settledBoxes(page), 'name, password and repeat show their rule messages');

      // all fine, repeat confirmed
      await field(page, T.auth.userName).fill('layout-probe');
      await field(page, T.auth.password).fill('Layout-Passwort-1');
      await field(page, T.account.repeatPassword).fill('Layout-Passwort-1');
      await expect(page.getByText(T.account.rules.matches)).toBeVisible();
      expectScreenUnmoved(step2, await settledBoxes(page), 'every field is valid and the repeat is confirmed');

      // the server refuses the code: back at step 1, the screen equals the starting screen
      await takeSignIn();
      await page.getByRole('button', { name: T.auth.createAccount, exact: true }).click();
      await expect(page.getByText(T.auth.badSetupCode)).toBeVisible();
      expectScreenUnmoved(empty, await settledBoxes(page), 'the server refuses the setup code');
    });
  });
}

test.describe('the real setup', () => {
  // first start of the helper: the introduction opens by itself after the first sign-in
  test.use({ helper: 'fresh' });

test('setup with the real code creates the administrator, signs in, keeps the view and opens the introduction once', async ({ page, context, T }) => {
  expect(SETUP_CODE, 'E2E_SETUP_CODE must hold the code of the fresh instance (run through e2e/run.ps1)').not.toBe('');
  await toAdminStep(page, T, SETUP_CODE);
  await typeInto(field(page, T.auth.userName), ADMIN.userName);
  await field(page, T.auth.password).fill(ADMIN.password);
  await field(page, T.account.repeatPassword).fill(ADMIN.password);
  await takeSignIn();
  await page.getByRole('button', { name: T.auth.createAccount, exact: true }).click();

  // lands on the view that was asked for before the setup
  await expect(page.getByRole('heading', { name: T.candidates.title })).toBeVisible();
  expect(page.url()).toContain('tab=candidates');
  await expect(page.getByTestId('user-area')).toContainText(ADMIN.userName);
  await expect(page.getByTestId('user-area')).toContainText(T.account.roles.admin);
  await expect(page.getByRole('dialog', { name: fill(T.helper.introLabel, { n: 1, total: T.helper.intro.length }) })).toBeVisible();

  fs.mkdirSync(STATE_DIR, { recursive: true });
  await context.storageState({ path: ADMIN_STATE_FILE });
});
});

test('the setup screen is gone for good: the same address now shows the sign-in', async ({ page, T }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: T.auth.setupTitle })).toHaveCount(0);
});
