import { test, expect } from './fixtures';
import { adminApi, configurePlex, ok, resetFakePlex, seedCandidates } from './helpers/api';
import { fill } from './helpers/ui';

/**
 * Which Plex users count. The users come from the fake Plex server (owner, anna, and one nameless system account).
 * PINs of Home users are only offered for accounts that plex.tv reports as protected Home users; plex.tv has fixed
 * external hosts and cannot be faked, so the PIN field is not covered by the browser suite (its rule is unit tested).
 */
test.use({ signedIn: 'admin' });

interface PlexUser {
  accountId: number;
  name: string;
  included: boolean;
}

test.beforeEach(async () => {
  const admin = await adminApi();
  // everybody counts again BEFORE the scan, so the candidate list starts from the same point every time
  await resetFakePlex();
  await configurePlex(admin);
  await ok(await admin.post('/api/plex-users/refresh'), 'refresh');
  for (const u of await ok<PlexUser[]>(await admin.get('/api/plex-users'), 'plex users')) {
    if (!u.included) await ok(await admin.put(`/api/plex-users/${u.accountId}`, { data: { included: true } }), 'include');
  }
  await seedCandidates(admin);
  await admin.dispose();
});

test('the users of the Plex server are listed, the nameless system account is folded away', async ({ page, T }) => {
  await page.goto('/?tab=admin&section=plex-users');
  await expect(page.getByTestId('plex-user-1')).toContainText('owner');
  await expect(page.getByTestId('plex-user-1')).toContainText(T.plexUsers.kinds.owner);
  await expect(page.getByTestId('plex-user-7')).toContainText('anna');
  await expect(page.getByTestId('plex-user-8')).toHaveCount(0);
  await page.getByRole('button', { name: fill(T.plexUsers.showHidden, { n: 1 }) }).click();
  await expect(page.getByTestId('plex-user-8')).toContainText(fill(T.plexUsers.unnamed, { id: 8 }));
});

test('two users switched off in quick succession both keep their state', async ({ page, T }) => {
  await page.goto('/?tab=admin&section=plex-users');
  const owner = page.getByRole('switch', { name: fill(T.plexUsers.counts, { name: 'owner' }) });
  const anna = page.getByRole('switch', { name: fill(T.plexUsers.counts, { name: 'anna' }) });
  await expect(owner).toHaveAttribute('aria-checked', 'true');
  await expect(anna).toHaveAttribute('aria-checked', 'true');
  // Two requests that are really in flight at the same time: hold both updates at the browser until both have been
  // sent, then let them go together. (Two clicks fired at once in one page would not do: only one hit-target check
  // runs per page at a time.)
  const held: Array<() => Promise<void>> = [];
  await page.route('**/api/plex-users/*', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    held.push(() => route.continue());
  });
  await owner.click();
  await anna.click();
  await expect.poll(() => held.length).toBe(2);
  await Promise.all(held.map((release) => release()));
  await page.unroute('**/api/plex-users/*');
  // the server has both ...
  const admin = await adminApi();
  await expect
    .poll(async () => (await ok<PlexUser[]>(await admin.get('/api/plex-users'), 'plex users')).filter((u) => [1, 7].includes(u.accountId)).map((u) => u.included))
    .toEqual([false, false]);
  await admin.dispose();
  // ... and so does the screen
  await expect(owner).toHaveAttribute('aria-checked', 'false');
  await expect(anna).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(page.getByRole('switch', { name: fill(T.plexUsers.counts, { name: 'owner' }) })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('switch', { name: fill(T.plexUsers.counts, { name: 'anna' }) })).toHaveAttribute('aria-checked', 'false');
});

test('a user who does not count no longer protects a title: the scan result follows', async () => {
  const admin = await adminApi();
  const before = (await ok<Array<{ title: string }>>(await admin.get('/api/candidates'), 'candidates')).map((c) => c.title);
  expect(before).not.toContain('Anna Recent');
  await ok(await admin.put('/api/plex-users/7', { data: { included: false } }), 'exclude anna');
  await ok(await admin.post('/api/scan', { data: { sendNotification: false } }), 'scan');
  const after = (await ok<Array<{ title: string }>>(await admin.get('/api/candidates'), 'candidates')).map((c) => c.title);
  expect(after).toContain('Anna Recent');
  await admin.dispose();
});
