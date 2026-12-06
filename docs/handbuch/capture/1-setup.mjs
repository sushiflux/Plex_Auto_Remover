import { start, snap, login, adminShot, sleep, BASE, LANG, CODE, PW, ADMIN, FAKE, T, DIR } from './lib.mjs';
const { browser, page } = await start();
// ---- first-time setup ----
await page.goto(BASE + '/');
await page.waitForSelector('.auth-form');
await page.locator('input').first().fill(CODE);
await snap(page, 'setup-1', '.auth-body', { pad: 28 });
await page.keyboard.press('Enter');
await sleep(page, 600);
await page.locator('input').nth(0).fill(ADMIN);
await page.locator('input[type=password]').nth(0).fill(PW);
await page.locator('input[type=password]').nth(1).fill(PW);
await sleep(page, 300);
await snap(page, 'setup-2', '.auth-body', { pad: 28 });
await page.getByRole('button', { name: T.createAccount }).click();
await sleep(page, 2500);
// ---- connect Plex ----
await page.goto(BASE + '/?tab=admin&section=plex-server');
await sleep(page, 1000);
await page.locator('input').nth(0).fill(FAKE);
await page.locator('input').nth(1).fill('DEMO-TOKEN');
await page.getByRole('button', { name: T.save, exact: true }).click();
await sleep(page, 1200);
// dry-run on
await page.goto(BASE + '/?tab=admin&section=deletion');
await sleep(page, 900);
await page.getByRole('switch', { name: T.dry }).click();
await page.getByRole('button', { name: T.save, exact: true }).click();
await sleep(page, 1200);
// plex users + scan
await page.goto(BASE + '/?tab=admin&section=plex-users');
await sleep(page, 800);
await page.getByRole('button', { name: T.reload }).click();
await sleep(page, 3500);
await page.goto(BASE + '/');
await sleep(page, 900);
await page.getByRole('button', { name: T.scan }).click();
await sleep(page, 7000);
console.log(page.url());
await browser.close();
