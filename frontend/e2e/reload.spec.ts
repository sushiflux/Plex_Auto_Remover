import { test, expect } from './fixtures';
import { adminApi, createUser, seedCandidates } from './helpers/api';

/**
 * F5 keeps the exact view: page, administration tab, filters and sort order, open dialogs and the sidebar state all
 * live in the address (or in browser storage) instead of in transient component state. Back/forward follow it.
 */
test.use({ signedIn: 'admin' });

test.describe('reload keeps the view', () => {
  test('administration tab, via the sidebar', async ({ page, T }) => {
    await page.goto('/');
    await page.getByRole('link', { name: T.nav.admin }).click();
    await page.getByRole('tab', { name: T.admin.tabs.discord }).click();
    expect(page.url()).toContain('tab=admin');
    expect(page.url()).toContain('section=discord');
    await page.reload();
    await expect(page.getByRole('tab', { name: T.admin.tabs.discord })).toHaveAttribute('aria-selected', 'true');
  });

  test('candidate sort, view and library filter', async ({ page, T }) => {
    const admin = await adminApi();
    await seedCandidates(admin);
    await admin.dispose();
    await page.goto('/?tab=candidates');
    await page.getByRole('button', { name: T.candidates.sortTitle }).click();
    await page.getByRole('button', { name: T.candidates.viewGrid }).click();
    await page.getByRole('complementary').getByRole('button', { name: 'Serien' }).click();
    const address = page.url();
    await page.reload();
    expect(page.url()).toBe(address);
    await expect(page.getByRole('button', { name: T.candidates.viewGrid })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: T.candidates.sortTitle })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toContainText('Serien');
    await expect(page.getByText('Flat Show')).toBeVisible();
    await expect(page.getByText('Old Unwatched')).toHaveCount(0);
  });

  test('activity log filters (period, action) and the open tab', async ({ page, T }) => {
    await page.goto('/?tab=admin&section=activity');
    await page.getByRole('button', { name: T.activity.periods.month }).click();
    await page.getByRole('combobox', { name: T.activity.action }).selectOption('login_succeeded');
    await expect(page.getByTestId('activity-table')).toBeVisible();
    await page.reload();
    expect(page.url()).toContain('section=activity');
    await expect(page.getByRole('button', { name: T.activity.periods.month })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('combobox', { name: T.activity.action })).toHaveValue('login_succeeded');
  });

  test('account tab', async ({ page, T }) => {
    await page.goto('/?tab=account');
    await page.getByRole('tab', { name: T.account.tabs['2fa'] }).click();
    await page.reload();
    await expect(page.getByRole('tab', { name: T.account.tabs['2fa'] })).toHaveAttribute('aria-selected', 'true');
  });

  test('open dialogs: create user, reset password of a user, about; Esc closes and clears the address', async ({ page, T }) => {
    const admin = await adminApi();
    const user = await createUser(admin, 'viewer', 'e2e-reload');
    await admin.dispose();
    await page.goto('/?tab=admin');
    await page.getByRole('button', { name: T.users.create, exact: true }).click();
    await page.reload();
    await expect(page.getByRole('dialog', { name: T.users.createTitle })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(page.url()).not.toContain('dialog=');

    await page.getByTestId(`pw-${user.userName}`).click();
    expect(page.url()).toMatch(/dialog=resetpw&uid=\d+/);
    await page.reload();
    await expect(page.getByRole('alertdialog')).toContainText(user.userName);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: T.nav.about }).click();
    expect(page.url()).toContain('about=1');
    await page.reload();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(page.url()).not.toContain('about=1');
  });

  test('the collapsed sidebar is remembered', async ({ page, T }) => {
    await page.goto('/');
    await page.getByRole('button', { name: T.nav.collapse }).click();
    await expect(page.getByRole('complementary')).toHaveClass(/rail/);
    expect((await page.getByRole('complementary').boundingBox())!.width).toBeLessThan(100);
    await page.reload();
    await expect(page.getByRole('complementary')).toHaveClass(/rail/);
    await page.getByRole('button', { name: T.nav.expand }).click();
    await expect(page.getByRole('complementary')).not.toHaveClass(/rail/);
  });

  test('back and forward walk through the visited views', async ({ page, T }) => {
    await page.goto('/');
    await page.getByRole('link', { name: T.nav.candidates }).click();
    await page.getByRole('link', { name: T.nav.whitelist }).click();
    await expect(page.getByRole('heading', { name: T.whitelist.title, level: 1 })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: T.dashboard.title, level: 1 })).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toBeVisible();
  });

  test('saving keeps the user on the tab and the scroll position', async ({ page, T }) => {
    await page.setViewportSize({ width: 1280, height: 380 });
    await page.goto('/?tab=admin&section=rules');
    const viewport = page.locator('main [data-overlayscrollbars-viewport]').first();
    const days = page.getByLabel(T.rules.inactivityDays, { exact: true });
    await days.fill('181');
    // scrolled down: the save button stays reachable (sticky header)
    await viewport.evaluate((e) => e.scrollTo(0, 140));
    const before = await viewport.evaluate((e) => e.scrollTop);
    expect(before).toBeGreaterThan(50);
    await page.getByRole('button', { name: T.admin.save, exact: true }).click();
    await expect(page.getByText(T.admin.allSaved)).toBeVisible();
    expect(await viewport.evaluate((e) => e.scrollTop)).toBeGreaterThanOrEqual(before - 3);
    expect(page.url()).toContain('section=rules');
    await days.fill('180');
    await viewport.evaluate((e) => e.scrollTo(0, 0));
    await page.getByRole('button', { name: T.admin.save, exact: true }).click();
    await expect(page.getByText(T.admin.allSaved)).toBeVisible();
  });
});
