import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { adminApi, configurePlex, createUser, resetFakePlex } from './helpers/api';
import { PLEX_TOKEN, PLEX_URL } from './helpers/env';
import { field, fill, typeInto } from './helpers/ui';

/**
 * Live validation of every form: type with real key presses, and the message must be on screen BEFORE any blur or click.
 * Rules the server also checks are shown with the current state ("Zu kurz: 5 von mindestens 8"), the field gets
 * aria-invalid, and a message goes away the moment the value is fine. Nothing here sends a form with a rule violation.
 */
test.use({ signedIn: 'admin' });

const invalid = (f: ReturnType<typeof field>) => expect(f).toHaveAttribute('aria-invalid', 'true');
const valid = (f: ReturnType<typeof field>) => expect(f).toHaveAttribute('aria-invalid', 'false');

test.describe('own password (account)', () => {
  test('every rule reacts on each key press; the repeat is flagged early and re-checked', async ({ page, T }) => {
    await page.goto('/?tab=account');
    const current = field(page, T.account.currentPassword);
    const password = field(page, T.account.newPassword);
    const repeat = field(page, T.account.repeatPassword);

    // untouched and empty: calm
    await valid(current);
    // typing and emptying again asks for a value
    await current.pressSequentially('x');
    await current.press('Backspace');
    await expect(page.getByText(T.validation.required).first()).toBeVisible();
    await invalid(current);

    await password.pressSequentially('abc');
    await expect(page.getByText(fill(T.account.rules.minLength, { min: 10, n: 3 }))).toBeVisible();
    await expect(page.locator('.rules li.bad')).toHaveCount(2); // too short, no digit
    await password.pressSequentially('defghij1');
    await expect(page.locator('.rules li.bad')).toHaveCount(0);
    await expect(page.getByText(fill(T.account.rules.minLength, { min: 10, n: 11 }))).toBeVisible();

    await repeat.pressSequentially('abx');
    await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
    await invalid(repeat);
    await repeat.fill('');
    await repeat.pressSequentially('abcdefghij1');
    await expect(page.getByText(T.account.rules.matches)).toBeVisible();
    await password.pressSequentially('2'); // the first field changed: the repeat no longer matches
    await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
  });

  test('the password may not equal the user name', async ({ page, T }) => {
    await page.goto('/?tab=account');
    await field(page, T.account.newPassword).pressSequentially('admin');
    await expect(page.getByText(T.account.rules.notUserName)).toBeVisible();
    await expect(page.locator('.rules li.bad', { hasText: T.account.rules.notUserName })).toBeVisible();
  });

  test('pressing the button with problems marks every field and sends nothing', async ({ page, T }) => {
    await page.goto('/?tab=account');
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/api/account/password')) sent.push(r.url());
    });
    await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
    await expect(page.getByText(T.validation.required).first()).toBeVisible();
    await invalid(field(page, T.account.currentPassword));
    await invalid(field(page, T.account.newPassword));
    await invalid(field(page, T.account.repeatPassword));
    expect(sent).toEqual([]);
  });
});

test.describe('create user dialog', () => {
  const open = async (page: Page, T: import('./fixtures').Strings) => {
    await page.goto('/?tab=admin');
    await page.getByRole('button', { name: T.users.create, exact: true }).click();
    return page.getByRole('dialog');
  };

  test('user name rules show on each key press with the current state', async ({ page, T }) => {
    const dialog = await open(page, T);
    const name = field(dialog, T.auth.userName);
    await name.pressSequentially('ab');
    await expect(dialog.getByText(fill(T.account.rules.userNameShort, { n: 2, min: 3 }))).toBeVisible();
    await invalid(name);
    await name.pressSequentially('c');
    await expect(dialog.getByText(fill(T.account.rules.userNameShort, { n: 3, min: 3 }))).toHaveCount(0);
    await valid(name);
    await name.pressSequentially(' ');
    await expect(dialog.getByText(fill(T.account.rules.userNameChar, { char: ' ' }))).toBeVisible();
    await name.fill('x'.repeat(32));
    await name.pressSequentially('y');
    await expect(dialog.getByText(fill(T.account.rules.userNameLong, { n: 33, max: 32 }))).toBeVisible();
  });

  test('sending an incomplete form marks every problem at once, then a taken name is answered at the name field', async ({ page, T }) => {
    const dialog = await open(page, T);
    const posts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/admin/users')) posts.push(r.url());
    });
    await dialog.getByRole('button', { name: T.users.createAction, exact: true }).click();
    await invalid(field(dialog, T.auth.userName));
    await invalid(field(dialog, T.users.initialPassword));
    await invalid(field(dialog, T.users.repeatInitialPassword));
    expect(posts).toEqual([]);

    // a complete form for a name that exists: the server answer shows at the name field and vanishes when it is edited
    await typeInto(field(dialog, T.auth.userName), 'admin');
    await typeInto(field(dialog, T.users.initialPassword), 'Gueltiges-Passwort-1');
    await typeInto(field(dialog, T.users.repeatInitialPassword), 'Gueltiges-Passwort-1');
    await dialog.getByRole('button', { name: T.users.createAction, exact: true }).click();
    await invalid(field(dialog, T.auth.userName));
    await expect(dialog.locator('[data-invalid] .hint.err').first()).toBeVisible();
    expect(posts).toHaveLength(1);
    await field(dialog, T.auth.userName).pressSequentially('2');
    await expect(dialog.locator('.hint.err')).toHaveCount(0);
    await valid(field(dialog, T.auth.userName));
  });

  test('the create dialog stays in the address, so a reload keeps it open', async ({ page, T }) => {
    await open(page, T);
    expect(page.url()).toContain('dialog=create');
    await page.reload();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test.describe('reset password dialog (administration)', () => {
  test('the new password is checked live', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-rp');
    await admin.dispose();
    await page.goto('/?tab=admin');
    await page.getByTestId(`pw-${user.userName}`).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await field(dialog, T.users.newPassword).pressSequentially('kurz');
    await expect(dialog.getByText(fill(T.account.rules.minLength, { min: 10, n: 4 }))).toBeVisible();
    await field(dialog, T.account.repeatPassword).pressSequentially('lang');
    await expect(dialog.getByText(T.account.rules.mismatch)).toBeVisible();
    await field(dialog, T.users.newPassword).fill('');
    await field(dialog, T.users.newPassword).pressSequentially(user.userName); // equals the name, ignoring case
    await expect(dialog.getByText(T.account.rules.notUserName).first()).toBeVisible();
  });
});

test.describe('settings tabs', () => {
  test('rules: whole numbers within the range, "required" after emptying, the range with the typed value', async ({ page, T }) => {
    await page.goto('/?tab=admin&section=rules');
    const days = field(page, T.rules.inactivityDays);
    await days.press('Control+a');
    await days.press('Backspace');
    await expect(page.getByText(T.validation.required)).toBeVisible();
    await days.pressSequentially('abc');
    await expect(page.getByText(fill(T.validation.notInteger, { value: 'abc' }))).toBeVisible();
    await invalid(days);
    await days.press('Control+a');
    await days.pressSequentially('5000');
    await expect(page.getByText(fill(T.validation.outOfRange, { value: 5000, min: 1, max: 3650 }))).toBeVisible();
    const interval = field(page, T.rules.scanIntervalDays);
    await interval.press('Control+a');
    await interval.pressSequentially('366');
    await expect(page.getByText(fill(T.validation.outOfRange, { value: 366, min: 1, max: 365 }))).toBeVisible();
    await interval.press('Backspace');
    await expect(page.getByText(fill(T.validation.outOfRange, { value: 366, min: 1, max: 365 }))).toHaveCount(0);
  });

  test('saving with a rule violation sends nothing, says so, and keeps the user on the tab', async ({ page, T }) => {
    await page.goto('/?tab=admin&section=rules');
    const puts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PUT' && r.url().endsWith('/api/settings')) puts.push(r.url());
    });
    const days = field(page, T.rules.inactivityDays);
    await days.press('Control+a');
    await days.pressSequentially('0');
    await expect(page.getByText(fill(T.validation.outOfRange, { value: 0, min: 1, max: 3650 }))).toBeVisible();
    await page.getByRole('button', { name: T.admin.save, exact: true }).click();
    await expect(page.getByText(T.admin.fixErrors).first()).toBeVisible();
    expect(puts).toEqual([]);
    expect(page.url()).toContain('section=rules');
    await days.press('Control+a');
    await days.pressSequentially('180');
    await expect(page.getByText(fill(T.validation.outOfRange, { value: 0, min: 1, max: 3650 }))).toHaveCount(0);
  });

  test('Plex server: the address rule names what is wrong, a too long token states length and limit', async ({ page, T }) => {
    await page.goto('/?tab=admin&section=plex-server');
    const url = field(page, T.plexServer.url);
    await url.press('Control+a');
    await url.pressSequentially('plex');
    await expect(page.getByText(T.validation.urlScheme)).toBeVisible();
    await invalid(url);
    await url.press('Control+a');
    await url.pressSequentially('http://u:p@host');
    await expect(page.getByText(T.validation.urlCredentials)).toBeVisible();
    await url.press('Control+a');
    await url.pressSequentially('http://host:32400/?a=1');
    await expect(page.getByText(T.validation.urlQuery)).toBeVisible();
    await url.press('Control+a');
    await url.pressSequentially('http://tower:32400');
    await valid(url);

    const token = field(page, T.plexServer.token);
    await token.fill('x'.repeat(200));
    await valid(token);
    await token.pressSequentially('y');
    await expect(page.getByText(fill(T.validation.tooLong, { n: 201, max: 200 }))).toBeVisible();
    await invalid(token);
    // the test button is inert while a field is red
    await expect(page.getByRole('button', { name: T.plexServer.test, exact: true })).toHaveAttribute('aria-disabled', 'true');
  });

  test('path mapping: an untouched new row is calm, then absolute-path and missing-side rules appear while typing', async ({ page, T }) => {
    await page.goto('/?tab=admin&section=paths');
    await page.getByRole('button', { name: T.paths.add }).click();
    await expect(page.locator('.hint.err')).toHaveCount(0);
    const group = page.getByRole('group', { name: fill(T.paths.rule, { n: 1 }) });
    const plex = field(group, T.paths.plexPrefix);
    const local = field(group, T.paths.localPrefix);
    await plex.pressSequentially('movies');
    await expect(group.getByText(T.validation.pathAbsolute)).toBeVisible();
    await invalid(plex);
    // the other side is still untouched and empty: calm. Touched and emptied again it says what is missing.
    await valid(local);
    await local.pressSequentially('x');
    await local.press('Backspace');
    await expect(group.getByText(T.validation.pathMissingLocal)).toBeVisible();
    await plex.press('Control+a');
    await plex.pressSequentially('/data/movies');
    await expect(group.getByText(T.validation.pathAbsolute)).toHaveCount(0);
    await local.pressSequentially('/');
    await expect(group.getByText(T.validation.pathRoot)).toBeVisible();
    await local.pressSequentially('media');
    await expect(group.locator('.hint.err')).toHaveCount(0);
  });

  test('Discord: webhook host, scheme and port and the public address are checked on each key press', async ({ page, T }) => {
    await page.goto('/?tab=admin&section=discord');
    const hook = field(page, T.discord.webhookNew);
    await hook.pressSequentially('http://discord.com');
    await expect(page.getByText(T.validation.webhookScheme)).toBeVisible();
    await hook.press('Control+a');
    await hook.pressSequentially('https://example.com/api/webhooks/1/a');
    await expect(page.getByText(fill(T.validation.webhookHost, { host: 'example.com' }))).toBeVisible();
    await hook.press('Control+a');
    await hook.pressSequentially('https://discord.com:8443/api/webhooks/1/a');
    await expect(page.getByText(T.validation.webhookPort)).toBeVisible();
    await hook.press('Control+a');
    await hook.pressSequentially('https://discord.com/api/webhooks/1/abc');
    await valid(hook);

    const pub = field(page, T.discord.publicUrl);
    await pub.pressSequentially('tower');
    await expect(page.getByText(T.validation.publicUrl)).toBeVisible();
    await pub.pressSequentially('.local');
    await expect(page.getByText(T.validation.publicUrl)).toBeVisible();
    await pub.press('Control+a');
    await pub.pressSequentially('http://tower.local:8080');
    await valid(pub);
  });
});

test.describe('server answers about a field', () => {
  test('a changed Plex address without a new token is answered at the token field and goes away when the token is typed', async ({ page, T }) => {
    const admin = await adminApi();
    await resetFakePlex();
    await configurePlex(admin);
    await admin.dispose();
    await page.goto('/?tab=admin&section=plex-server');
    const url = field(page, T.plexServer.url);
    await url.press('Control+a');
    await url.pressSequentially('http://localhost:39999');
    await page.getByRole('button', { name: T.admin.save, exact: true }).click();
    const token = field(page, T.plexServer.token);
    await invalid(token);
    await expect(page.locator('[data-invalid] .hint.err').first()).toBeVisible();
    await token.pressSequentially('N');
    await valid(token);
    await expect(page.locator('.hint.err')).toHaveCount(0);
    // restore the working connection so later specs find it as before
    const again = await adminApi();
    await configurePlex(again, { plexUrl: PLEX_URL, plexToken: PLEX_TOKEN });
    await again.dispose();
  });
});

// Not covered on purpose: the sign-in form (name and password have no rules) and free-text fields without a rule.
