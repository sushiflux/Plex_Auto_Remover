import { expect, type Locator, type Page } from '@playwright/test';
import type { Strings } from '../fixtures';
import { takeSignIn } from './budget';

export { fill } from '../../src/lib/format';

/** Types like a user: one key press per character, so the live validation runs on every keystroke. */
export async function typeInto(field: Locator, text: string): Promise<void> {
  await field.click();
  await field.fill('');
  await field.pressSequentially(text);
}

/** Types one more character at the end without clearing (for rules that depend on the length). */
export async function typeMore(field: Locator, text: string): Promise<void> {
  await field.pressSequentially(text);
}

export const field = (scope: Page | Locator, label: string) => scope.getByLabel(label, { exact: true });

/** Fills and sends the sign-in form (one sign-in step of the server's budget). */
export async function uiSignIn(page: Page, T: Strings, userName: string, password: string): Promise<void> {
  await field(page, T.auth.userName).fill(userName);
  await field(page, T.auth.password).fill(password);
  await takeSignIn(userName);
  await page.getByRole('button', { name: T.auth.signIn, exact: true }).click();
}

/** Fills and sends the code step. */
export async function uiSubmitCode(page: Page, T: Strings, userName: string, code: string): Promise<void> {
  await field(page, T.auth.code).fill(code);
  await takeSignIn(userName);
  await page.getByRole('button', { name: T.auth.confirm, exact: true }).click();
}

/** The signed-in app is on screen: sidebar with the user area. */
export async function expectSignedIn(page: Page, userName?: string): Promise<void> {
  const area = page.getByTestId('user-area');
  await expect(area).toBeVisible();
  if (userName) await expect(area).toContainText(userName);
}

/** The sign-in form is on screen. */
export async function expectLoginScreen(page: Page, T: Strings): Promise<void> {
  await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
}

/** Opens the user menu and picks an entry by its visible name. */
export async function openUserMenuItem(page: Page, name: string): Promise<void> {
  await page.getByTestId('user-area').locator('.ug-name').click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

/** Visible error notices (role=alert) in the floating notice layer. */
export const notices = (page: Page) => page.getByTestId('notice-layer');

/** The current text selection or copy: what the last "Copy" button put on the clipboard. */
export async function lastCopied(page: Page): Promise<string> {
  const copies = await page.evaluate(() => (window as unknown as { __copies: string[] }).__copies);
  return copies[copies.length - 1] ?? '';
}
