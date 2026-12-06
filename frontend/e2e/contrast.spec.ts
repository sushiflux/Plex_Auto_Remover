import type { Page } from '@playwright/test';
import { test, expect, type Strings } from './fixtures';
import { adminApi, candidates, createUser, ok, seedCandidates } from './helpers/api';
import { expectNoFindings, scanContrast, tokenPairs } from './helpers/contrast';
import { settledBoxes } from './helpers/layout';
import { notices } from './helpers/ui';

/**
 * WCAG contrast on the real rendered pages, computed with getComputedStyle: 4.5:1 for text (3:1 for large text) and
 * 3:1 for field borders and toggles, in BOTH themes (light and dark), on every main screen, dialog and notice.
 * Where a gradient or an image sits behind a text the pair cannot be computed; such elements are counted as skipped.
 */
const THEMES = ['light', 'dark'] as const;

test.beforeAll(async () => {
  const admin = await adminApi();
  const list = await seedCandidates(admin);
  // a protected title, simulated deletions (log entries) and users in every state
  const keep = list.find((c) => c.title === 'Midnight Orchard')!;
  await ok(await admin.post(`/api/candidates/${keep.id}/keep`, { data: { reason: 'Contrast check' } }), 'keep');
  const del = list.filter((c) => c.title !== 'Midnight Orchard').slice(0, 2).map((c) => c.id);
  await ok(await admin.post('/api/candidates/delete', { data: { candidateIds: del, dryRunOverride: true } }), 'dry-run delete');
  await ok(await admin.post('/api/plex-users/refresh'), 'plex users');
  const off = await createUser(admin, 'viewer', 'e2e-ctr-off');
  await ok(await admin.put(`/api/admin/users/${off.id}`, { data: { disabled: true } }), 'disable user');
  await createUser(admin, 'viewer', 'e2e-ctr-new');
  expect((await candidates(admin)).length).toBeGreaterThan(0);
  await admin.dispose();
});

interface Screen {
  name: string;
  path: string;
  root?: string;
  /** Extra steps after the page opened (open a dialog, trigger a message). */
  prepare?: (page: Page, T: Strings) => Promise<void>;
}

const SCREENS: Screen[] = [
  { name: 'overview', path: '/' },
  { name: 'candidates (list)', path: '/?tab=candidates' },
  { name: 'candidates (grid)', path: '/?tab=candidates&view=grid' },
  { name: 'never delete', path: '/?tab=whitelist' },
  { name: 'log', path: '/?tab=logs' },
  { name: 'users', path: '/?tab=admin' },
  { name: 'Plex users', path: '/?tab=admin&section=plex-users' },
  { name: 'Plex server', path: '/?tab=admin&section=plex-server' },
  { name: 'rules', path: '/?tab=admin&section=rules' },
  { name: 'deletion', path: '/?tab=admin&section=deletion' },
  { name: 'path mapping', path: '/?tab=admin&section=paths', prepare: async (p, T) => void (await p.getByRole('button', { name: T.paths.add }).click()) },
  { name: 'Discord', path: '/?tab=admin&section=discord' },
  { name: 'updates', path: '/?tab=admin&section=updates' },
  { name: 'activity log', path: '/?tab=admin&section=activity' },
  { name: 'account: password', path: '/?tab=account' },
  { name: 'account: two-factor', path: '/?tab=account&section=2fa' },
  { name: 'account: appearance', path: '/?tab=account&section=look' },
  { name: 'about dialog', path: '/?about=1', root: '.dlg' },
  { name: 'create user dialog', path: '/?tab=admin&dialog=create', root: '.dlg' },
  {
    name: 'confirm dialog',
    path: '/?tab=whitelist',
    root: '.dlg',
    prepare: async (p, T) => void (await p.getByRole('button', { name: T.whitelist.remove }).first().click()),
  },
  {
    name: 'fields with messages',
    path: '/?tab=admin&section=rules',
    prepare: async (p, T) => {
      await p.getByLabel(T.rules.inactivityDays, { exact: true }).fill('abc');
      await p.getByLabel(T.rules.scanIntervalDays, { exact: true }).fill('');
      await p.getByLabel(T.rules.scanIntervalDays, { exact: true }).pressSequentially('0');
      await expect(p.locator('.hint.err').first()).toBeVisible();
    },
  },
  {
    name: 'error notice',
    path: '/?tab=candidates',
    root: '[data-testid=notice-layer]',
    prepare: async (p, T) => {
      // the server answers the "keep" action with an internal error: a floating error notice with details
      await p.route('**/api/candidates/*/keep', (r) =>
        r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal_error', message: 'Interner Fehler. Fehler-ID: 7f3c2a91', errorId: '7f3c2a91' }) }),
      );
      await p.getByRole('button', { name: T.candidates.keep }).first().click();
      const n = notices(p).getByRole('alert');
      await expect(n).toBeVisible();
      await n.getByRole('button', { name: T.common.details }).click();
    },
  },
  {
    name: 'success notice',
    path: '/?tab=candidates',
    root: '[data-testid=notice-layer]',
    prepare: async (p, T) => {
      await p.getByRole('button', { name: T.candidates.keep }).first().click();
      await expect(notices(p).getByRole('status')).toBeVisible();
    },
  },
];

for (const theme of THEMES) {
  test.describe(`contrast, ${theme} theme`, () => {
    test.use({ signedIn: 'admin', theme });

    test('design tokens: text, accent, danger, success, controls and toggles', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByTestId('user-area')).toBeVisible();
      const t = (name: string, fg: string, bg: string, min: number) => ({ name, fg: `--c-${fg}`, bg: `--c-${bg}`, min });
      const findings = await tokenPairs(page, [
        t('text on background', 'text', 'bg', 4.5),
        t('text on surface', 'text', 'surface', 4.5),
        t('text on surface-alt', 'text', 'surface-alt', 4.5),
        t('muted text on background', 'text-muted', 'bg', 4.5),
        t('muted text on surface', 'text-muted', 'surface', 4.5),
        t('muted text on surface-alt', 'text-muted', 'surface-alt', 4.5),
        t('accent text on surface', 'accent-text', 'surface', 4.5),
        t('accent text on background', 'accent-text', 'bg', 4.5),
        t('accent text on accent-soft', 'accent-text', 'accent-soft', 4.5),
        t('label on primary button', 'on-accent', 'accent-fill', 4.5),
        t('danger text on surface', 'danger-text', 'surface', 4.5),
        t('danger text on danger-soft', 'danger-text', 'danger-soft', 4.5),
        { name: 'white on filled danger button', fg: '#ffffff', bg: '--c-danger-fill', min: 4.5 },
        t('success on surface', 'success', 'surface', 4.5),
        t('success on success-soft', 'success', 'success-soft', 4.5),
        t('field border on surface (UI)', 'control-border', 'surface', 3),
        t('field border on background (UI)', 'control-border', 'bg', 3),
        t('accent line on surface (UI)', 'accent', 'surface', 3),
        t('toggle on vs surface (UI)', 'toggle-on', 'surface', 3),
        t('toggle off vs surface (UI)', 'toggle-off', 'surface', 3),
        t('toggle knob on "on"', 'toggle-knob', 'toggle-on', 3),
        t('toggle knob on "off"', 'toggle-knob', 'toggle-off', 3),
        t('focus ring vs surface (UI)', 'accent-fill', 'surface', 3),
        t('scrollbar thumb vs surface (UI)', 'thumb', 'surface', 3),
        t('scrollbar thumb vs background (UI)', 'thumb', 'bg', 3),
        t('beta badge', 'badge-beta-text', 'badge-beta-bg', 4.5),
        t('nightly badge', 'badge-nightly-text', 'badge-nightly-bg', 4.5),
      ]);
      expect(findings.map((f) => `${f.ratio}:1 < ${f.required}:1  ${f.what}`)).toEqual([]);
    });

    for (const screen of SCREENS) {
      test(`${screen.name}`, async ({ page, T }) => {
        await page.goto(screen.path);
        await expect(page.locator('main').first()).toBeVisible();
        await screen.prepare?.(page, T);
        await settledBoxes(page, screen.root ? { root: screen.root, exclude: '.never' } : {});
        expectNoFindings(await scanContrast(page, screen.root ?? 'body'), `${screen.name} (${theme})`);
      });
    }

    test('tooltip in the collapsed sidebar', async ({ page, T }) => {
      await page.goto('/');
      await page.getByRole('button', { name: T.nav.collapse }).click();
      await page.getByRole('link', { name: T.nav.candidates }).hover();
      await expect(page.getByRole('tooltip')).toBeVisible();
      await settledBoxes(page);
      expectNoFindings(await scanContrast(page, '[role=tooltip]'), `tooltip (${theme})`);
    });

    test('the status pages (always English)', async ({ page }) => {
      for (const code of [401, 403, 404, 429, 500, 503]) {
        await page.goto(`/?status=${code}`);
        await expect(page.getByTestId(`status-${code}`)).toBeVisible();
        await settledBoxes(page);
        expectNoFindings(await scanContrast(page, '.status'), `status ${code} (${theme})`);
      }
    });
  });

  test.describe(`contrast, ${theme} theme, first start`, () => {
    test.use({ signedIn: 'admin', theme, helper: 'fresh' });

    test('introduction and hint card', async ({ page, T }) => {
      await page.goto('/');
      const intro = page.getByRole('dialog').first();
      await expect(intro).toBeVisible();
      await settledBoxes(page, { root: '.intro' });
      expectNoFindings(await scanContrast(page, '.intro'), `introduction (${theme})`);
      await page.getByRole('button', { name: T.helper.skip }).first().click();
      const card = page.getByTestId('hint-card');
      await expect(card).toBeVisible();
      await settledBoxes(page, { root: '.hcard' });
      expectNoFindings(await scanContrast(page, '.hcard'), `hint card (${theme})`);
    });
  });

  test.describe(`contrast, ${theme} theme, signed out`, () => {
    test.use({ signedIn: 'none', theme });

    test('the sign-in page', async ({ page, T }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: T.auth.signIn, level: 1 })).toBeVisible();
      await settledBoxes(page);
      expectNoFindings(await scanContrast(page, '.auth-form'), `sign-in form (${theme})`);
      expectNoFindings(await scanContrast(page, '.brand'), `brand panel (${theme})`);
    });
  });
}
