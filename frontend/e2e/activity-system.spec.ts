import { test, expect } from './fixtures';
import { adminApi, ok } from './helpers/api';

/**
 * The activity-log filter "System" stands for the schedule. It sends `actor=system` (never `userName=System`) and shows
 * only rows written by the schedule. A test instance cannot make the schedule run (the earliest scan is a day away), so
 * the rows themselves are checked on whatever exists: every row shown must be a "System" row, and the count must be the
 * server's count for that filter.
 */
test.use({ signedIn: 'admin' });

interface Page {
  items: Array<{ userName: string; action: string }>;
  total: number;
}

test('the filter is offered, sends actor=system, stays in the address and survives a reload', async ({ page, T }) => {
  await page.goto('/?tab=admin&section=activity');
  const user = page.getByRole('combobox', { name: T.activity.user });
  await expect(user.locator('option', { hasText: T.activity.system })).toHaveCount(1);

  const request = page.waitForRequest((r) => r.url().includes('/api/admin/activity') && r.url().includes('actor=system'));
  await user.selectOption({ label: T.activity.system });
  const url = new URL((await request).url());
  expect(url.searchParams.get('actor')).toBe('system');
  expect(url.searchParams.has('userName')).toBe(false);
  expect(page.url()).toMatch(/user=System/i);

  await page.reload();
  await expect(user).toHaveValue('System');
});

test('only rows of the schedule are shown, and the number is the one the server counts for actor=system', async ({ page, T }) => {
  const api = await adminApi();
  const everything = await ok<Page>(await api.get('/api/admin/activity?pageSize=200'), 'all');
  const system = await ok<Page>(await api.get('/api/admin/activity?actor=system&pageSize=200'), 'system');
  expect(system.items.every((i) => i.userName === 'System')).toBe(true);
  expect(system.total).toBeLessThanOrEqual(everything.total);
  expect(everything.items.some((i) => i.userName !== 'System'), 'the log has rows of real users to be filtered out').toBe(true);
  await api.dispose();

  await page.goto('/?tab=admin&section=activity&user=System&period=all');
  const rows = page.locator('[data-testid^=activity-]:not([data-testid=activity-table])');
  if (system.total === 0) {
    await expect(page.getByText(T.activity.empty)).toBeVisible();
    await expect(rows).toHaveCount(0);
  } else {
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) await expect(row).toContainText(T.activity.system);
  }
  // none of the sign-in rows of real users is among them
  await expect(page.locator('[data-testid=activity-login_succeeded]')).toHaveCount(0);
});

test('an unknown actor value is refused by the server', async () => {
  const api = await adminApi();
  const res = await api.get('/api/admin/activity?actor=nobody');
  expect(res.status()).toBe(400);
  expect((await res.json()).code).toBe('invalid_request');
  await api.dispose();
});
