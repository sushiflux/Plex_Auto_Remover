import { test, expect } from './fixtures';
import { adminApi, configurePlex, resetFakePlex, seedCandidates } from './helpers/api';
import { takeAccountCheck } from './helpers/budget';
import { ADMIN, WIDTHS, type Lang, type WidthName } from './helpers/env';
import { expectScreenUnmoved, settledBoxes } from './helpers/layout';
import { field, fill, lastCopied } from './helpers/ui';

/**
 * "Nothing moves" inside the signed-in app: every form and every kind of message, German and English, desktop and
 * 375 px wide. Messages that are meant to float (notices) must lie over the page, not push it.
 */
test.use({ signedIn: 'admin' });

const COMBOS: Array<{ lang: Lang; width: WidthName }> = [
  { lang: 'de', width: 'desktop' },
  { lang: 'de', width: 'narrow' },
  { lang: 'en', width: 'desktop' },
  { lang: 'en', width: 'narrow' },
];

for (const { lang, width } of COMBOS) {
  test.describe(`app forms (${lang}, ${width})`, () => {
    test.use({ lang, viewport: WIDTHS[width] });

    test('own password: rule messages, required, repeat and the server answer move nothing', async ({ page, T }) => {
      await page.goto('/?tab=account');
      await expect(page.getByRole('heading', { name: T.account.passwordTitle })).toBeVisible();
      const before = await settledBoxes(page);

      await field(page, T.account.currentPassword).pressSequentially('x');
      await field(page, T.account.currentPassword).press('Backspace');
      await field(page, T.account.newPassword).pressSequentially('abc');
      await field(page, T.account.repeatPassword).pressSequentially('zz');
      await expect(page.getByText(T.account.rules.mismatch)).toBeVisible();
      await expect(page.getByText(T.validation.required).first()).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'rule messages, "required" and the mismatch show');

      await field(page, T.account.currentPassword).fill('Falsches-Passwort-1');
      await field(page, T.account.newPassword).fill('Gueltiges-Passwort-9');
      await field(page, T.account.repeatPassword).fill('Gueltiges-Passwort-9');
      await expect(page.getByText(T.account.rules.matches)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'every rule is met and the repeat is confirmed');
      await takeAccountCheck(ADMIN.userName);
      await page.getByRole('button', { name: T.account.changePassword, exact: true }).click();
      await expect(page.getByText(T.account.badCurrent)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'the server says the current password is wrong');
    });

    test('create user dialog: name and password rules and a taken name move nothing', async ({ page, T }) => {
      await page.goto('/?tab=admin&dialog=create');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const before = await settledBoxes(page, { root: '.dlg' });

      await field(dialog, T.auth.userName).pressSequentially('a!');
      await field(dialog, T.users.initialPassword).pressSequentially('abc');
      await field(dialog, T.users.repeatInitialPassword).pressSequentially('zz');
      await expect(dialog.getByText(T.account.rules.mismatch)).toBeVisible();
      await expect(dialog.getByText(fill(T.account.rules.userNameChar, { char: '!' }))).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page, { root: '.dlg' }), 'rule messages show in the dialog');

      await field(dialog, T.auth.userName).fill(ADMIN.userName);
      await field(dialog, T.users.initialPassword).fill('Gueltiges-Passwort-1');
      await field(dialog, T.users.repeatInitialPassword).fill('Gueltiges-Passwort-1');
      await dialog.getByRole('button', { name: T.users.createAction, exact: true }).click();
      await expect(dialog.locator('[data-invalid] .hint.err').first()).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page, { root: '.dlg' }), 'the server says the name is taken');
    });

    test('rules tab: number messages and the unsaved indicator move nothing', async ({ page, T }) => {
      await page.goto('/?tab=admin&section=rules');
      await expect(field(page, T.rules.inactivityDays)).toBeVisible();
      const before = await settledBoxes(page);
      const days = field(page, T.rules.inactivityDays);
      await days.press('Control+a');
      await days.pressSequentially('5000');
      await expect(page.getByText(fill(T.validation.outOfRange, { value: 5000, min: 1, max: 3650 }))).toBeVisible();
      const interval = field(page, T.rules.scanIntervalDays);
      await interval.press('Control+a');
      await interval.pressSequentially('abc');
      await expect(page.getByText(fill(T.validation.notInteger, { value: 'abc' }))).toBeVisible();
      // the indicator is part of the header only from 640 px up (hidden on phones by design)
      if (width === 'desktop') await expect(page.getByText(T.admin.unsaved).first()).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'two number messages and the "unsaved" indicator show');
      await interval.press('Control+a');
      await interval.press('Backspace');
      await expect(page.getByText(T.validation.required)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), '"required" replaces a message');
    });

    test('Plex server tab: address messages and the connection result move nothing', async ({ page, T }) => {
      const admin = await adminApi();
      await resetFakePlex();
      await configurePlex(admin);
      await admin.dispose();
      await page.goto('/?tab=admin&section=plex-server');
      await expect(page.getByTestId('plex-test-result')).toBeVisible();
      const before = await settledBoxes(page);

      await page.getByRole('button', { name: T.plexServer.test, exact: true }).click();
      await expect(page.getByTestId('plex-test-result')).toContainText(fill(T.plexServer.connected, { name: 'Fake Plex' }));
      expectScreenUnmoved(before, await settledBoxes(page), 'the connection test result fills its reserved slot');

      const url = field(page, T.plexServer.url);
      await url.press('Control+a');
      await url.pressSequentially('plex');
      await expect(page.getByText(T.validation.urlScheme)).toBeVisible();
      await field(page, T.plexServer.token).fill('x'.repeat(201));
      await expect(page.getByText(fill(T.validation.tooLong, { n: 201, max: 200 }))).toBeVisible();
      const withErrors = await settledBoxes(page);
      expectScreenUnmoved(before, withErrors, 'the address and token messages show');
    });

    test('path mapping tab: row messages move nothing', async ({ page, T }) => {
      await page.goto('/?tab=admin&section=paths');
      await page.getByRole('button', { name: T.paths.add }).click();
      const group = page.getByRole('group', { name: fill(T.paths.rule, { n: 1 }) });
      await expect(group).toBeVisible();
      const before = await settledBoxes(page);
      await field(group, T.paths.plexPrefix).pressSequentially('movies');
      await expect(group.getByText(T.validation.pathAbsolute)).toBeVisible();
      // the other side is untouched and stays calm until it was touched and emptied again
      await field(group, T.paths.localPrefix).pressSequentially('x');
      await field(group, T.paths.localPrefix).press('Backspace');
      await expect(group.getByText(T.validation.pathMissingLocal)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'the path rule and the missing side show');
      await field(group, T.paths.localPrefix).pressSequentially('/');
      await expect(group.getByText(T.validation.pathRoot)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'the root-path message shows');
    });

    test('Discord tab: webhook and address messages move nothing', async ({ page, T }) => {
      await page.goto('/?tab=admin&section=discord');
      await expect(field(page, T.discord.webhookNew)).toBeVisible();
      const before = await settledBoxes(page);
      await field(page, T.discord.webhookNew).pressSequentially('https://example.com/api/webhooks/1/a');
      await expect(page.getByText(fill(T.validation.webhookHost, { host: 'example.com' }))).toBeVisible();
      await field(page, T.discord.publicUrl).pressSequentially('tower');
      await expect(page.getByText(T.validation.publicUrl)).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page), 'the webhook and address messages show');
    });

    test('an error notice lies over the page: nothing beneath it moves, copying changes no size', async ({ page, T }) => {
      const admin = await adminApi();
      await seedCandidates(admin);
      await admin.dispose();
      // the server answers the "keep" action with an internal error
      await page.route('**/api/candidates/*/keep', (r) =>
        r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal_error', message: 'Interner Fehler. Fehler-ID: 7f3c2a91', errorId: '7f3c2a91' }) }),
      );
      await page.goto('/?tab=candidates');
      await expect(page.locator('.cv-auto span.font-semibold').first()).toBeVisible();
      const before = await settledBoxes(page, { exclude: '[data-testid=notice-layer]' });
      await page.getByRole('button', { name: T.candidates.keep }).first().click();
      const error = page.getByTestId('notice-layer').getByRole('alert');
      await expect(error).toContainText(T.errors.keepFailed);
      await expect(error).toContainText('internal_error');
      expect(await page.getByTestId('notice-layer').evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
      expectScreenUnmoved(before, await settledBoxes(page, { exclude: '[data-testid=notice-layer]' }), 'an error notice appears');

      // unfolding the details grows the notice, never the page
      await error.getByRole('button', { name: T.common.details }).click();
      await expect(error.locator('.notice-b')).toBeVisible();
      expectScreenUnmoved(before, await settledBoxes(page, { exclude: '[data-testid=notice-layer]' }), 'the notice details unfold');
      // the notice stays inside the window and its text is complete (nothing cut)
      const box = (await error.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(WIDTHS[width].width);
      const clipped = await error.evaluate((el) => Array.from(el.querySelectorAll<HTMLElement>('*')).filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible' && !n.closest('[data-overlayscrollbars-viewport]')).length);
      expect(clipped, 'elements whose text is cut off').toBe(0);

      // "Copy" changes the label to "Copied" without changing the button
      const copy = error.getByRole('button', { name: T.common.copyAria });
      const copyBefore = await copy.boundingBox();
      await copy.click();
      await expect(copy).toContainText(T.common.copied);
      expect(await copy.boundingBox()).toEqual(copyBefore);
      expect(await lastCopied(page)).toContain('7f3c2a91');
    });

    test('a failed connection test is answered at the address field and moves nothing', async ({ page, T }) => {
      const admin = await adminApi();
      await resetFakePlex();
      await configurePlex(admin);
      await admin.dispose();
      await page.goto('/?tab=admin&section=plex-server');
      await expect(page.getByTestId('plex-test-result')).toBeVisible();
      const before = await settledBoxes(page);
      await field(page, T.plexServer.url).fill('http://127.0.0.1:9'); // nothing listens there
      await field(page, T.plexServer.token).fill('x');
      const typed = await settledBoxes(page);
      await page.getByRole('button', { name: T.plexServer.test, exact: true }).click();
      await expect(page.locator('[data-invalid] .hint.err').first()).toBeVisible();
      expectScreenUnmoved(typed, await settledBoxes(page), 'the connection test fails and the answer shows at the address field');
      void before;
    });
  });
}

test.describe('candidates toolbar', () => {
  for (const { lang, width } of COMBOS) {
    test.describe(`(${lang}, ${width})`, () => {
      test.use({ lang, viewport: WIDTHS[width] });

      test('selecting titles moves neither header nor toolbar', async ({ page }) => {
        const admin = await adminApi();
        await seedCandidates(admin);
        await admin.dispose();
        await page.goto('/?tab=candidates');
        await expect(page.locator('.cv-auto span.font-semibold').first()).toBeVisible();
        const toolbar = { root: 'main', exclude: '[data-testid=notice-layer], .cv-auto, .card' };
        const before = await settledBoxes(page, toolbar);
        await page.getByRole('checkbox').first().check();
        await page.getByRole('checkbox').nth(1).check();
        await expect(page.getByText(new RegExp(lang === 'de' ? '^2 ausgewählt' : '^2 selected'))).toBeVisible();
        const after = await settledBoxes(page, { root: 'main > div > div > div', exclude: '[data-testid=notice-layer], .cv-auto, .card' });
        // the toolbar buttons keep their place; only their text (counter) and the summary line may differ
        expectScreenUnmoved(before, after, 'two titles are selected', [/p\.-/]);
      });
    });
  }
});

test.describe('no horizontal overflow at 375 px', () => {
  const paths = ['/', '/?tab=candidates', '/?tab=candidates&view=grid', '/?tab=whitelist', '/?tab=logs', '/?tab=admin', '/?tab=admin&section=plex-users', '/?tab=admin&section=plex-server', '/?tab=admin&section=rules', '/?tab=admin&section=deletion', '/?tab=admin&section=paths', '/?tab=admin&section=discord', '/?tab=admin&section=updates', '/?tab=admin&section=activity', '/?tab=account', '/?tab=account&section=2fa', '/?tab=account&section=look', '/?status=404'];
  for (const lang of ['de', 'en'] as const) {
    test.describe(lang, () => {
      test.use({ lang, viewport: WIDTHS.narrow });
      test(`every page fits the window width (${lang})`, async ({ page }) => {
        const wide: string[] = [];
        for (const path of paths) {
          await page.goto(path);
          await expect(page.locator('main, [data-testid^=status-]').first()).toBeVisible();
          await expect.poll(() => page.evaluate(() => document.querySelector('main [data-overlayscrollbars-viewport]') !== null || document.querySelector('[data-testid^=status-]') !== null)).toBe(true);
          const r = await page.evaluate(() => {
            const viewport = document.querySelector('main [data-overlayscrollbars-viewport]') ?? document.documentElement;
            return { content: viewport.scrollWidth, shown: viewport.clientWidth, document: document.documentElement.scrollWidth };
          });
          if (r.content > r.shown + 1 || r.document > 376) wide.push(`${path} ${JSON.stringify(r)}`);
        }
        expect(wide, 'pages wider than the window').toEqual([]);
      });
    });
  }
});

/**
 * The red close button in the notch of every window sits flush in the top-right corner of the window's outer box and
 * never reaches past it, in both themes and at both widths. Measured with getBoundingClientRect after the entrance
 * animation; the numbers are printed so a failure (and a pass) can be read from the run.
 */
interface NotchMeasure {
  dialog: { left: number; top: number; right: number; bottom: number };
  button: { left: number; top: number; right: number; bottom: number; width: number; height: number };
}

async function measureNotch(page: import('@playwright/test').Page, dialogSelector: string): Promise<NotchMeasure> {
  await settledBoxes(page, { root: dialogSelector });
  return page.evaluate((selector) => {
    const dialog = document.querySelector(selector)!.getBoundingClientRect();
    const button = document.querySelector(`${selector} .notch button`)!.getBoundingClientRect();
    const pick = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    return { dialog: pick(dialog), button: { ...pick(button), width: button.width, height: button.height } };
  }, dialogSelector);
}

function expectNotchInCorner(what: string, m: NotchMeasure): void {
  const topGap = m.button.top - m.dialog.top;
  const rightGap = m.dialog.right - m.button.right;
  console.log(`NOTCH ${what}: dialog x ${m.dialog.left.toFixed(2)}..${m.dialog.right.toFixed(2)} y ${m.dialog.top.toFixed(2)}..${m.dialog.bottom.toFixed(2)}; button ${m.button.width.toFixed(2)}x${m.button.height.toFixed(2)} x ${m.button.left.toFixed(2)}..${m.button.right.toFixed(2)} y ${m.button.top.toFixed(2)}..${m.button.bottom.toFixed(2)}; gap top ${topGap.toFixed(2)} right ${rightGap.toFixed(2)}`);
  const detail = `${what}: dialog ${JSON.stringify(m.dialog)}, button ${JSON.stringify(m.button)}`;
  expect.soft(m.button.right, `button.right must not pass dialog.right (${detail})`).toBeLessThanOrEqual(m.dialog.right + 0.5);
  expect.soft(m.button.top, `button.top must not rise above dialog.top (${detail})`).toBeGreaterThanOrEqual(m.dialog.top - 0.5);
  expect.soft(Math.abs(topGap), `button flush with the top edge (${detail})`).toBeLessThanOrEqual(1);
  expect.soft(Math.abs(rightGap), `button flush with the right edge (${detail})`).toBeLessThanOrEqual(1);
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of ['desktop', 'narrow'] as const) {
    test.describe(`close button in the notch (${theme}, ${width})`, () => {
      test.use({ theme, viewport: WIDTHS[width] });

      test('generic window (create user): the red button lies inside the corner of the outer box', async ({ page }) => {
        await page.goto('/?tab=admin&dialog=create');
        await expect(page.locator('.dlg')).toBeVisible();
        expectNotchInCorner(`create-user ${theme} ${width}`, await measureNotch(page, '.dlg'));
      });

      test('introduction: the red button lies inside the corner of the outer box', async ({ page, T }) => {
        const dialog = page.getByRole('dialog', { name: fill(T.helper.introLabel, { n: 1, total: T.helper.intro.length }) });
        // first start of the helper: the introduction opens by itself
        await page.addInitScript(() => {
          window.localStorage.removeItem('par-helper-intro');
        });
        await page.goto('/');
        await expect(dialog).toBeVisible();
        expectNotchInCorner(`intro ${theme} ${width}`, await measureNotch(page, '.intro'));
      });
    });
  }
}
