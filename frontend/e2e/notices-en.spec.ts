import { test, expect } from './fixtures';
import { adminApi, configurePlex, fakePlex, ok, resetFakePlex, seedCandidates } from './helpers/api';
import { fill, notices } from './helpers/ui';
import { renderNotice } from '../src/lib/notices';
import { strings } from '../src/i18n';

/**
 * Texts that the server writes as finished German sentences carry a code and parameters (backend/API.md, "Notices").
 * The English UI renders them from its own catalog: no German sentence may show up there, and the concrete values (days,
 * thresholds, names) must survive. The rendering rules themselves are unit tested (src/lib/notices.test.ts).
 *
 * Not reachable end to end: the 409 scan_required of the server needs candidates without any known Plex account, which only
 * exists in a database that was filled before the account table (an upgrade). The server side is covered by the backend tests;
 * here the answer is injected and the notice with its "Scan now" button is checked in the browser.
 */
test.use({ signedIn: 'admin' });

const GERMAN_DELETE_ANSWER = {
  code: 'scan_required',
  message: 'Vor dem Löschen ist ein neuer Scan nötig: Die Plex-Benutzerkonten (auch das des Server-Besitzers) sind noch nicht bekannt, zum Beispiel nach einer Aktualisierung der App. Bitte zuerst „Jetzt scannen“ ausführen.',
};

for (const lang of ['de', 'en'] as const) {
  test.describe(`deleting before the first scan (${lang})`, () => {
    test.use({ lang });

    test('answers 409 scan_required with a notice in the UI language that offers the scan right there', async ({ page, T }) => {
      const admin = await adminApi();
      await seedCandidates(admin);
      await admin.dispose();
      await page.route('**/api/candidates/delete', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify(GERMAN_DELETE_ANSWER) }));

      await page.goto('/?tab=candidates');
      await page.getByRole('checkbox').first().check();
      await page.getByRole('button', { name: new RegExp(`^${T.candidates.deleteSelected}`) }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: T.candidates.confirmDryRunAction }).click();

      const error = notices(page).getByRole('alert');
      await expect(error).toContainText(T.errors.deleteFailed);
      await expect(error).toContainText('scan_required');
      // folded open by default: the sentence is what the user needs
      if (lang === 'de') await expect(error).toContainText('Vor dem Löschen ist ein neuer Scan nötig');
      else {
        // the sentence itself is English; the server's original German stays in the technical details by design
        await expect(error.locator('.notice-b p').first()).toHaveText(strings.en.errorsEn.scan_required);
      }
      const scanButton = error.getByRole('button', { name: T.dashboard.scanNow });
      await expect(scanButton).toBeVisible();

      // the button runs the scan and takes the notice away
      const scan = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/scan'));
      await scanButton.click();
      await scan;
      await expect(error).toHaveCount(0);
    });
  });
}

test.describe('English rendering of server texts', () => {
  test.use({ lang: 'en' });

  test('the warnings of a scan are English, with their values, and no German sentence is left', async ({ page, T }) => {
    const admin = await adminApi();
    await resetFakePlex();
    await configurePlex(admin);
    // what a scan reports (the German texts of the server), to know what must not appear
    const first = await ok<{ warnings: Array<{ code: string | null; message: string; params: Record<string, string> }> }>(
      await admin.post('/api/scan', { data: { sendNotification: false } }),
      'scan',
    );
    await admin.dispose();
    expect(first.warnings.length, 'the scan reports warnings (plex.tv cannot be reached with the fake token)').toBeGreaterThan(0);

    await page.goto('/');
    await page.getByRole('button', { name: T.dashboard.scanNow }).click();
    const warn = notices(page).getByRole('status').first();
    await expect(warn).toContainText(/Scan finished with \d+ warning/);
    const text = await warn.innerText();
    for (const w of first.warnings) {
      expect(text, `German sentence in the English UI: ${w.message}`).not.toContain(w.message);
      expect(text).toContain(renderNotice(w, 'en', strings.en));
    }
    // and the copy button holds the same English text
    await warn.getByRole('button', { name: T.common.copyAria }).click();
    const copied = await page.evaluate(() => (window as unknown as { __copies: string[] }).__copies.at(-1) ?? '');
    for (const w of first.warnings) expect(copied).not.toContain(w.message);
  });

  test('a skip reason of the deletion is English with its numbers, in the result notice and in the log', async ({ page, T }) => {
    const admin = await adminApi();
    try {
      await seedCandidates(admin);
      await configurePlex(admin, { dryRun: false }); // the re-check before deleting runs in every mode; nothing is deleted here
      // after the scan the owner watches the title again: the re-check must skip it
      await fakePlex('/__view?key=101&account=1&daysAgo=1');

      await page.goto('/?tab=candidates');
      await page.getByRole('checkbox', { name: fill(T.candidates.selectItem, { title: 'Old Unwatched' }) }).check();
      await page.getByRole('button', { name: new RegExp(`^${T.candidates.deleteSelected}`) }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: T.candidates.confirmDeleteAction }).click();

      const result = notices(page).getByRole('status').first();
      await expect(result).toContainText('Old Unwatched');
      await expect(result).toContainText(/Last watched \d+ day\(s\) ago \(threshold 180 days\)\./);
      await expect(result).not.toContainText('Zuletzt vor');
      expect(await fakePlex<string[]>('/__deleted')).toEqual([]);

      await page.getByRole('link', { name: T.nav.logs }).click();
      const row = page.locator('.cv-auto').filter({ hasText: 'Old Unwatched' }).filter({ hasText: T.logs.skipped }).first();
      await expect(row).toContainText(/Last watched \d+ day\(s\) ago \(threshold 180 days\)\./);
      await expect(row).not.toContainText('Zuletzt vor');
    } finally {
      await configurePlex(admin); // dry run on again
      await resetFakePlex();
      await admin.dispose();
    }
  });
});
