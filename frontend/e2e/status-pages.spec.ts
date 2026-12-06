import { test, expect } from './fixtures';
import { lastCopied } from './helpers/ui';

/**
 * Status and crash pages are always English, whatever the UI language (UI rule). They appear for the first load
 * failing with 401/403/404/429/500/503 or no connection at all, for unknown addresses, and (crash page) when the
 * app itself throws while drawing a screen.
 */
const PAGES = [
  { code: 401, big: '401', title: 'Sign-in required' },
  { code: 403, big: '403', title: 'Access denied' },
  { code: 404, big: '404', title: 'Page not found' },
  { code: 429, big: '429', title: 'Too many requests' },
  { code: 500, big: '500', title: 'Something went wrong' },
  { code: 503, big: '503', title: 'Service unavailable' },
] as const;

for (const lang of ['de', 'en'] as const) {
  test.describe(`status pages by address, UI language ${lang}`, () => {
    test.use({ signedIn: 'admin', lang });

    for (const p of PAGES) {
      test(`?status=${p.code} is the English "${p.title}" page`, async ({ page }) => {
        await page.goto(`/?status=${p.code}`);
        const status = page.getByTestId(`status-${p.code}`);
        await expect(status).toBeVisible();
        await expect(status).toHaveAttribute('lang', 'en');
        await expect(status.getByRole('heading', { level: 1 })).toHaveText(p.title);
        await expect(status.locator('.big')).toHaveText(p.big);
        await expect(status).toContainText(`Error ${p.code}`);
        await expect(status.getByRole('button', { name: 'Back to overview' })).toBeVisible();
      });
    }
  });
}

test.describe('status pages for a failing first load', () => {
  test.use({ signedIn: 'admin' });

  for (const p of PAGES.filter((x) => x.code >= 429 || x.code === 403)) {
    test(`the server answering ${p.code} shows the page with the server's code and message, and "Back" loads again`, async ({ page }) => {
      let failing = true;
      await page.route('**/api/dashboard', async (route) => {
        if (!failing) return route.continue();
        await route.fulfill({
          status: p.code,
          contentType: 'application/json',
          body: JSON.stringify({ code: `probe_${p.code}`, message: `Probe-Meldung ${p.code}`, ...(p.code === 500 ? { errorId: 'ab12cd34' } : {}) }),
        });
      });
      await page.goto('/');
      const status = page.getByTestId(`status-${p.code}`);
      await expect(status).toBeVisible();
      await expect(status.getByRole('heading', { level: 1 })).toHaveText(p.title);
      await expect(status).toContainText(`probe_${p.code}`);
      await expect(status).toContainText(`Probe-Meldung ${p.code}`);
      if (p.code === 500) await expect(status).toContainText('Error ID: ab12cd34');

      failing = false;
      await status.getByRole('button', { name: 'Back to overview' }).click();
      await expect(page.getByTestId('user-area')).toBeVisible();
      await expect(page.getByTestId(`status-${p.code}`)).toHaveCount(0);
    });
  }

  test('no connection to the server shows the "Server not reachable" page with copyable details', async ({ page }) => {
    await page.route('**/api/dashboard', (route) => route.abort('connectionrefused'));
    await page.goto('/');
    const status = page.getByTestId('status-offline');
    await expect(status).toBeVisible();
    await expect(status.getByRole('heading', { level: 1 })).toHaveText('Server not reachable');
    await expect(status.getByRole('button', { name: 'Copy details' })).toBeVisible();
    await status.getByRole('button', { name: 'Copy details' }).click();
    await expect(status.getByRole('button', { name: /Copied/ })).toBeVisible();
    const copied = await lastCopied(page);
    expect(copied).toContain('Error offline');
    expect(copied).toContain('network_error');
    expect(copied).toContain('URL:');
  });

  test('a 500 page offers copying the complete text including error ID, time and address', async ({ page }) => {
    await page.route('**/api/dashboard', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal_error', message: 'Interner Fehler. Fehler-ID: 7f3c2a91', errorId: '7f3c2a91' }) }),
    );
    await page.goto('/');
    const status = page.getByTestId('status-500');
    await status.getByRole('button', { name: 'Copy details' }).click();
    const copied = await lastCopied(page);
    for (const part of ['Error 500', 'Internal Server Error', 'internal_error', 'Error ID: 7f3c2a91', 'Time:', 'URL:']) expect(copied).toContain(part);
  });

  test('unknown pages and unknown administration tabs show the 404 page', async ({ page }) => {
    for (const path of ['/?tab=nonsense', '/?tab=admin&section=nonsense', '/?tab=account&section=nonsense']) {
      await page.goto(path);
      await expect(page.getByTestId('status-404')).toBeVisible();
    }
    await page.getByRole('button', { name: 'Back to overview' }).click();
    await expect(page.getByRole('heading', { name: 'Übersicht', level: 1 })).toBeVisible();
  });
});

test.describe('crash page', () => {
  test.use({ signedIn: 'admin' });

  test('an error while drawing a screen shows the calm English page with details and a reload button (release build)', async ({ page }) => {
    // candidates without a title make the sort by name throw while the list is drawn
    await page.route('**/api/candidates', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 1 }, { id: 2 }]) }));
    await page.goto('/?tab=candidates&sort=title');
    const crash = page.getByRole('alert').filter({ hasText: 'Something went wrong' });
    await expect(crash).toBeVisible();
    await expect(crash.getByRole('heading', { level: 1 })).toHaveText('Something went wrong');
    await expect(crash).toContainText('Your data on the server is not affected');
    await expect(crash.getByRole('button', { name: 'Reload page' })).toBeVisible();
    await crash.getByRole('button', { name: /Technical details/ }).click();
    await expect(crash.locator('pre, code').first()).toBeVisible();
    await crash.getByRole('button', { name: 'Copy details' }).click();
    await expect(crash.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copied = await lastCopied(page);
    expect(copied).toContain('localeCompare');
  });
});
