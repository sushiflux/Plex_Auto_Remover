import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { adminApi, fakePlex, ok, resetFakePlex, configurePlex } from './helpers/api';
import { PLEX_TOKEN, PLEX_URL } from './helpers/env';
import { fill, lastCopied, notices } from './helpers/ui';

/**
 * The core journey against the fake Plex server: set up the connection, scan in dry run, review candidates, keep a
 * title, delete through the app's own confirmation dialog (simulated first, then for real), read the log.
 * Per-user Plex tokens go through plex.tv, whose hosts are fixed in the app, so they cannot be faked and are not covered.
 */
test.describe.configure({ mode: 'serial' });
test.use({ signedIn: 'admin' });

const SEEDED = ['Paper Lanterns', 'Old Unwatched', 'Midnight Orchard', 'Flat Show']; // largest first
const PROTECTED = ['Owner Recent', 'Owner In Progress', 'Anna Recent', 'Kept Show'];

/** Titles of the candidate list in the order they are shown (list view). */
const listTitles = (page: Page) => page.locator('.cv-auto span.font-semibold');
const row = (page: Page, title: string) => page.locator('.cv-auto').filter({ has: page.locator('span.font-semibold', { hasText: title }) });

test.beforeAll(async () => {
  const admin = await adminApi();
  await resetFakePlex();
  // a clean starting point: a connection that points elsewhere (the test enters the right one), dry run, no protected titles
  await configurePlex(admin, { plexUrl: 'http://127.0.0.1:9' });
  const list = await ok<Array<{ id: number }>>(await admin.get('/api/whitelist'), 'whitelist');
  for (const e of list) await ok(await admin.delete(`/api/whitelist/${e.id}`), 'delete entry');
  await admin.dispose();
});

test.afterAll(async () => {
  const admin = await adminApi();
  await configurePlex(admin); // dry run on, Plex deletes
  await resetFakePlex();
  await admin.dispose();
});

test('the Plex connection is entered in the administration, tested, and saved', async ({ page, T }) => {
  await page.goto('/?tab=admin&section=plex-server');
  await page.getByLabel(T.plexServer.url, { exact: true }).fill(PLEX_URL);
  await page.getByLabel(T.plexServer.token, { exact: true }).fill(PLEX_TOKEN);
  await page.getByRole('button', { name: T.plexServer.test, exact: true }).click();
  const result = page.getByTestId('plex-test-result');
  await expect(result).toContainText(fill(T.plexServer.connected, { name: 'Fake Plex' }));
  await expect(result).toContainText('1.43.0.1000');
  await expect(result).toContainText(T.plexServer.allowDeletionOn);

  await expect(page.getByText(T.admin.unsaved)).toBeVisible();
  await page.getByRole('button', { name: T.admin.save, exact: true }).click();
  await expect(page.getByText(T.admin.allSaved)).toBeVisible();
  // saved on the server, the token is never sent back
  const admin = await adminApi();
  const settings = await ok<{ plexUrl: string; hasPlexToken: boolean; dryRun: boolean }>(await admin.get('/api/settings'), 'settings');
  expect(settings).toMatchObject({ plexUrl: PLEX_URL, hasPlexToken: true, dryRun: true });
  expect(JSON.stringify(settings)).not.toContain(PLEX_TOKEN);
  await admin.dispose();
  // stays on the same tab after saving
  expect(page.url()).toContain('section=plex-server');
});

test('the overview announces dry run; a scan finds exactly the unprotected titles and lands on the candidates', async ({ page, T }) => {
  await page.goto('/');
  await expect(page.getByText(T.dashboard.dryRunActive)).toBeVisible();
  await page.getByRole('button', { name: T.dashboard.scanNow }).click();
  await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toBeVisible();
  expect(page.url()).toContain('tab=candidates');
  // the notice in the floating layer says that the scan finished (with or without hints about plex.tv)
  await expect(notices(page).getByRole('status').first()).toBeVisible();
  await expect(listTitles(page)).toHaveText(SEEDED.map((t) => new RegExp(`^${t}`)));
  const body = await page.locator('main').innerText();
  for (const title of PROTECTED) expect(body, `${title} must be protected`).not.toContain(title);
  // per-user activity is shown for the one title the owner watched long ago
  await expect(row(page, 'Old Unwatched')).toContainText('owner');
});

test('sorting, view and library filter live in the address', async ({ page, T }) => {
  await page.goto('/?tab=candidates');
  await expect(listTitles(page)).toHaveCount(4);
  await page.getByRole('button', { name: T.candidates.sortTitle }).click();
  await expect(listTitles(page)).toHaveText([/^Flat Show/, /^Midnight Orchard/, /^Old Unwatched/, /^Paper Lanterns/]);
  expect(page.url()).toContain('sort=title');
  await page.getByRole('button', { name: T.candidates.sortTitle }).click(); // same key again flips the direction
  await expect(listTitles(page)).toHaveText([/^Paper Lanterns/, /^Old Unwatched/, /^Midnight Orchard/, /^Flat Show/]);
  await page.getByRole('button', { name: T.candidates.viewGrid }).click();
  expect(page.url()).toContain('view=grid');
  await page.getByRole('button', { name: T.candidates.viewList }).click();

  await page.getByRole('complementary').getByRole('button', { name: 'Serien' }).click();
  expect(page.url()).toContain('lib=Serien');
  await expect(listTitles(page)).toHaveText([/^Flat Show/]);
  await expect(page.getByRole('heading', { name: T.candidates.title, level: 1 })).toContainText('Serien');
  await page.getByRole('complementary').getByRole('button', { name: T.candidates.allLibraries }).click();
  await expect(listTitles(page)).toHaveCount(4);
});

test('"never delete" protects a title at once; removing the protection asks first and brings it back at the next scan', async ({ page, T }) => {
  await page.goto('/?tab=candidates');
  await row(page, 'Midnight Orchard').getByRole('button', { name: T.candidates.keep }).click();
  await expect(notices(page)).toContainText(fill(T.candidates.keepDone, { title: 'Midnight Orchard' }));
  await expect(row(page, 'Midnight Orchard')).toHaveCount(0);
  await expect(listTitles(page)).toHaveCount(3);

  await page.getByRole('link', { name: T.nav.whitelist }).click();
  await expect(page.getByText('Midnight Orchard', { exact: true })).toBeVisible();
  // our own dialog, destructive tone, focus on the safe button, Esc cancels
  await page.getByRole('button', { name: T.whitelist.remove }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(fill(T.whitelist.confirmRemoveMsg, { title: 'Midnight Orchard' }));
  await expect(dialog.getByRole('button', { name: T.candidates.cancel })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Midnight Orchard', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: T.whitelist.remove }).click();
  await dialog.getByRole('button', { name: T.whitelist.remove }).click();
  await expect(page.getByText(T.whitelist.empty)).toBeVisible();

  const admin = await adminApi();
  await ok(await admin.post('/api/scan', { data: { sendNotification: false } }), 'scan');
  await admin.dispose();
  await page.goto('/?tab=candidates');
  await expect(listTitles(page)).toHaveCount(4);
});

test('deleting in dry run: our dialog, Esc sends nothing, confirming simulates and logs, no file or Plex item is touched', async ({ page, T }) => {
  await page.goto('/?tab=candidates');
  const deleteButton = page.getByRole('button', { name: new RegExp(`^${T.candidates.deleteSelected}`) });
  // nothing selected: the button is inert
  await expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('checkbox', { name: fill(T.candidates.selectItem, { title: 'Old Unwatched' }) }).check();
  await page.getByRole('checkbox', { name: fill(T.candidates.selectItem, { title: 'Flat Show' }) }).check();
  await expect(page.getByText(/^2 ausgewählt/)).toBeVisible();

  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/candidates/delete')) posts.push(r.url());
  });
  await deleteButton.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(/Dry-Run ist aktiv: 2 Titel/);
  await expect(dialog.getByRole('button', { name: T.candidates.confirmDryRunAction })).toBeFocused(); // not destructive in dry run
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([]);

  await deleteButton.click();
  await dialog.getByRole('button', { name: T.candidates.confirmDryRunAction }).click();
  await expect(notices(page)).toContainText(/Dry-Run abgeschlossen: 2 Titel/);
  await expect(page.getByText(/^2 ausgewählt/)).toHaveCount(0); // selection cleared
  expect(posts).toHaveLength(1);

  await page.getByRole('link', { name: T.nav.logs }).click();
  // (earlier specs may have logged simulated deletions of the same titles: look for at least one dry-run row each)
  for (const title of ['Old Unwatched', 'Flat Show']) {
    await expect(page.locator('.cv-auto').filter({ hasText: title }).filter({ hasText: T.logs.dryRun }).first()).toBeVisible();
  }
  expect(await fakePlex<string[]>('/__deleted')).toEqual([]);
  // dry run keeps the candidates
  await page.goto('/?tab=candidates');
  await expect(listTitles(page)).toHaveCount(4);
});

test('with dry run switched off the dialog warns that it cannot be undone, and the deletion really reaches Plex', async ({ page, T }) => {
  await page.goto('/?tab=admin&section=deletion');
  const dry = page.getByRole('switch', { name: T.deletion.dryRun });
  await expect(dry).toHaveAttribute('aria-checked', 'true');
  await dry.click();
  await expect(dry).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: T.admin.save, exact: true }).click();
  await expect(page.getByText(T.admin.allSaved)).toBeVisible();

  await page.goto('/');
  await expect(page.getByText(T.dashboard.liveModeActive)).toBeVisible();

  await page.goto('/?tab=candidates');
  await page.getByRole('checkbox', { name: fill(T.candidates.selectItem, { title: 'Paper Lanterns' }) }).check();
  await page.getByRole('button', { name: new RegExp(`^${T.candidates.deleteSelected}`) }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Das kann nicht rückgängig gemacht werden');
  await expect(dialog.getByRole('button', { name: T.candidates.cancel })).toBeFocused(); // destructive: focus on the safe button
  await dialog.getByRole('button', { name: T.candidates.confirmDeleteAction }).click();
  await expect(notices(page)).toContainText(/1 Titel \(12\.00 GB\) wurden gelöscht/);
  await expect(row(page, 'Paper Lanterns')).toHaveCount(0);
  expect(await fakePlex<string[]>('/__deleted')).toEqual(['105']);

  await page.getByRole('link', { name: T.nav.logs }).click();
  await expect(page.locator('.cv-auto').filter({ hasText: 'Paper Lanterns' }).filter({ hasText: T.logs.deleted }).first()).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('12.00 GB').first()).toBeVisible(); // freed so far
});

test('when Plex does not allow media deletion the answer is a complete, copyable error with its code', async ({ page, T }) => {
  await fakePlex('/__nodelete');
  await page.goto('/?tab=candidates');
  await page.getByRole('checkbox', { name: fill(T.candidates.selectItem, { title: 'Old Unwatched' }) }).check();
  await page.getByRole('button', { name: new RegExp(`^${T.candidates.deleteSelected}`) }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: T.candidates.confirmDeleteAction }).click();

  const error = notices(page).getByRole('alert');
  await expect(error).toContainText(T.errors.deleteFailed);
  await expect(error).toContainText('plex_media_deletion_disabled');
  await error.getByRole('button', { name: T.common.details }).click();
  await expect(error.locator('.notice-b')).toBeVisible();
  const shown = await error.innerText();
  // copy button: the complete text, also the parts that are shown folded
  await error.getByRole('button', { name: T.common.copyAria }).click();
  await expect(error.getByRole('button', { name: T.common.copyAria })).toContainText(T.common.copied);
  const copied = await lastCopied(page);
  for (const part of [T.errors.deleteFailed, 'plex_media_deletion_disabled', T.errors.version, T.errors.time]) expect(copied).toContain(part);
  expect(copied.length).toBeGreaterThan(shown.length / 2);
  expect(await fakePlex<string[]>('/__deleted')).toEqual(['105']); // nothing more was deleted
});
