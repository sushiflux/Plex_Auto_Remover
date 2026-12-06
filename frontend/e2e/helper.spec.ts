import type { Page } from '@playwright/test';
import { test, expect, type Strings } from './fixtures';
import { adminApi, createActiveUser, seedCandidates } from './helpers/api';
import { WIDTHS, type Lang, type WidthName } from './helpers/env';
import { fill } from './helpers/ui';

/**
 * The live helper: the introduction opens once by itself, every screen shows its hints on its first visit and never
 * again on its own, the "?" button brings them back, a control that is not on the page is skipped, and it never
 * talks over a dialog. Texts come from the app's own language files.
 */
const introDialog = (page: Page, T: Strings) => page.getByRole('dialog', { name: fill(T.helper.introLabel, { n: 1, total: T.helper.intro.length }) });
const hintCard = (page: Page) => page.getByTestId('hint-card');
const helpButton = (page: Page, T: Strings) => page.getByRole('button', { name: T.nav.help }).first();

/** Asserts that something does not show up within `ms` (checked every 100 ms, fails the moment it appears). */
async function staysAbsent(page: Page, absent: () => Promise<number>, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    expect(await absent(), `${what} appeared by itself`).toBe(0);
    await page.waitForTimeout(100);
  }
}

test.describe('first start (admin)', () => {
  test.use({ signedIn: 'admin', helper: 'fresh' });

  test('the introduction opens once by itself, steps through, ends with Esc; the screen hints follow once', async ({ page, T }) => {
    await page.goto('/');
    const intro = introDialog(page, T);
    await expect(intro).toBeVisible();
    await expect(intro).toContainText(T.helper.intro[0].title);
    // the focus starts on the primary button, so Enter or Space moves on
    await expect(page.getByRole('button', { name: T.helper.next, exact: true })).toBeFocused();
    await page.getByRole('button', { name: T.helper.next, exact: true }).click();
    await expect(page.getByRole('dialog', { name: fill(T.helper.introLabel, { n: 2, total: T.helper.intro.length }) })).toContainText(T.helper.intro[1].title);
    await page.getByRole('button', { name: T.helper.back, exact: true }).click();
    await expect(intro).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(intro).toHaveCount(0);

    // after the introduction, this screen's hints start by themselves, once
    await expect(hintCard(page)).toBeVisible();
    await expect(hintCard(page).locator('.cnt')).toHaveText(new RegExp(`^${fill(T.helper.stepOf, { n: 1, total: '\\d+' })}$`));
    await page.getByRole('button', { name: T.helper.skip }).click();
    await expect(hintCard(page)).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('heading', { name: T.dashboard.title, level: 1 })).toBeVisible();
    await staysAbsent(page, async () => (await introDialog(page, T).count()) + (await hintCard(page).count()), 1500, 'the introduction or hints');
  });

  test('the "?" button brings the hints back, steps run to "Done", arrow keys work', async ({ page, T }) => {
    await page.goto('/?tab=whitelist');
    await expect(introDialog(page, T)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: T.helper.skip }).click(); // the first-visit hints of this screen
    await expect(hintCard(page)).toHaveCount(0);

    await helpButton(page, T).click();
    const card = hintCard(page);
    await expect(card).toBeVisible();
    const total = Number((await card.locator('.cnt').innerText()).match(/\d+$/)![0]);
    expect(total).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < total; i++) {
      await expect(card.locator('.cnt')).toContainText(String(i));
      await page.keyboard.press('ArrowRight');
    }
    await expect(card.getByRole('button', { name: T.helper.done })).toBeVisible();
    await card.getByRole('button', { name: T.helper.done }).click();
    await expect(card).toHaveCount(0);
  });

  test('a dialog owns the screen: the introduction waits until it is closed', async ({ page, T }) => {
    await page.goto('/?about=1');
    await expect(page.getByRole('dialog')).toBeVisible();
    await staysAbsent(page, async () => introDialog(page, T).count(), 1500, 'the introduction (over an open dialog)');
    await page.keyboard.press('Escape');
    await expect(introDialog(page, T)).toBeVisible();
  });

  test('the account page restarts the introduction and all hints', async ({ page, T }) => {
    await page.goto('/?tab=account&section=look');
    await expect(introDialog(page, T)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: T.helper.skip }).click();
    await page.getByRole('button', { name: T.account.helperRestart }).click();
    await expect(introDialog(page, T)).toBeVisible();
  });
});

test.describe('storage refused by the browser', () => {
  test.use({ signedIn: 'admin', helper: 'fresh' });

  test('the app works without errors and the introduction stays closed for the session (memory fallback)', async ({ page, context, T }) => {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    await page.goto('/');
    await expect(introDialog(page, T)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: T.helper.skip }).click();
    await page.getByRole('link', { name: T.nav.logs }).click();
    await expect(page.getByRole('heading', { name: T.logs.title, level: 1 })).toBeVisible();
    await staysAbsent(page, async () => introDialog(page, T).count(), 1200, 'the introduction');
  });
});

test.describe('a control that is not on the page is skipped', () => {
  test('the viewer has no scan button and no administration entry, so those steps are not shown', async ({ newSession, T }) => {
    const admin = await adminApi();
    const viewer = await createActiveUser(admin, 'viewer', 'e2e-helper');
    await admin.dispose();
    const { page } = await newSession({ state: viewer.state, helper: 'fresh' });
    await page.goto('/');
    await expect(introDialog(page, T)).toBeVisible();
    await page.keyboard.press('Escape');
    const card = hintCard(page);
    await expect(card).toBeVisible();
    const titles: string[] = [];
    for (let i = 0; i < 20; i++) {
      titles.push(await card.locator('h3').innerText());
      const done = card.getByRole('button', { name: T.helper.done });
      if (await done.count()) break;
      await card.getByRole('button', { name: T.helper.next, exact: true }).click();
      await expect(card.locator('.cnt')).toContainText(String(i + 2));
    }
    expect(titles).not.toContain(T.helper.hints.scan[0]);
    expect(titles).not.toContain(T.helper.hints['nav-admin'][0]);
    expect(titles).toContain(T.helper.hints.stats[0]);
  });
});

/** Every main screen's hints in both widths: the card stays inside the window and the spotlight sits on a real control. */
const SCREENS: Array<[string, string]> = [
  ['dashboard', '/'],
  ['candidates', '/?tab=candidates'],
  ['whitelist', '/?tab=whitelist'],
  ['logs', '/?tab=logs'],
  ['admin:users', '/?tab=admin'],
  ['admin:plex-users', '/?tab=admin&section=plex-users'],
  ['admin:plex-server', '/?tab=admin&section=plex-server'],
  ['admin:rules', '/?tab=admin&section=rules'],
  ['admin:deletion', '/?tab=admin&section=deletion'],
  ['admin:paths', '/?tab=admin&section=paths'],
  ['admin:discord', '/?tab=admin&section=discord'],
  ['admin:updates', '/?tab=admin&section=updates'],
  ['admin:activity', '/?tab=admin&section=activity'],
  ['account:password', '/?tab=account'],
  ['account:2fa', '/?tab=account&section=2fa'],
  ['account:look', '/?tab=account&section=look'],
];

for (const { lang, width } of [
  { lang: 'de', width: 'desktop' },
  { lang: 'en', width: 'narrow' },
] as Array<{ lang: Lang; width: WidthName }>) {
  test.describe(`hint cards (${lang}, ${width})`, () => {
    test.use({ signedIn: 'admin', lang, viewport: WIDTHS[width] });

    test('on every main screen the card is inside the window and the spotlight is on a control', async ({ page, T }) => {
      const admin = await adminApi();
      await seedCandidates(admin);
      await admin.dispose();
      const problems: string[] = [];
      for (const [id, path] of SCREENS) {
        await page.goto(path);
        await expect(page.locator('main').first()).toBeVisible();
        await helpButton(page, T).click();
        let steps = 0;
        for (; steps < 20; steps++) {
          const card = hintCard(page);
          // the card is hidden for a moment while it is placed for the next step; it is gone only when the tour ended
          await expect.poll(async () => (await card.count()) === 0 || (await card.isVisible())).toBe(true);
          if ((await card.count()) === 0) break;
          const box = (await card.boundingBox())!;
          const vp = page.viewportSize()!;
          if (box.x < 0 || box.y < 0 || box.x + box.width > vp.width + 0.5 || box.y + box.height > vp.height + 0.5) problems.push(`${id} step ${steps + 1}: card outside ${JSON.stringify(box)}`);
          if ((await page.locator('.spot').count()) === 0) problems.push(`${id} step ${steps + 1}: no spotlight`);
          const last = await card.getByRole('button', { name: T.helper.done }).count();
          await card.getByRole('button').last().click();
          if (last) break;
        }
        if (steps === 0) problems.push(`${id}: no hint steps at all`);
        await expect(hintCard(page)).toHaveCount(0);
      }
      expect(problems).toEqual([]);
    });
  });
}
