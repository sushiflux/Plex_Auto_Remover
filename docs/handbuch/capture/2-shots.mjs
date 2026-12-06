import crypto from 'node:crypto';
import { start, snap, login, adminShot, sleep, BASE, LANG, PW, ADMIN, T, DIR } from './lib.mjs';
import { chromium } from 'playwright';

const PART = process.env.PART;
const de = LANG === 'de';
const KEEP = ['Plan 9 from Outer Space', 'The Gold Rush'];
const ACC = '[data-hint="acct-tabs"]';

function base32(s) { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of s.replace(/[^A-Z2-7]/g, '')) bits += a.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function totp(secret) {
  const counter = Math.floor(Date.now() / 30000); const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32(secret)).update(b).digest(); const o = h[19] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1000000)).padStart(6, '0');
}
/** Top part of the main area (page header and the first content), height in CSS pixels. */
async function mainTop(page, name, height, withSidebar = false) {
  const mb = await page.locator('main').boundingBox();
  const x = withSidebar ? 0 : mb.x;
  await page.screenshot({ path: `${DIR}/${name}.png`, clip: { x, y: 0, width: mb.x + mb.width - x, height } });
}

if (PART === 'A') {
  // ---- introduction dialog (fresh browser profile, helper not yet seen) ----
  {
    const { browser, page } = await start({ helper: false });
    await login(page);
    await sleep(page, 1200);
    await snap(page, 'helper-intro', page.locator('.dlg, [role=dialog]').first(), { pad: 36 });
    await browser.close();
  }
  const { page, browser } = await start();
  await login(page);
  await page.goto(BASE + '/?tab=candidates'); await sleep(page, 2000);
  await page.screenshot({ path: `${DIR}/candidates.png` });
  await page.getByRole('button', { name: T.grid }).first().click();
  await sleep(page, 1500);
  await page.screenshot({ path: `${DIR}/candidates-grid.png` });
  await page.getByRole('button', { name: T.list }).first().click();
  await sleep(page, 800);
  const boxes = page.getByRole('checkbox');
  for (let i = 0; i < 3; i++) await boxes.nth(i).check();
  await sleep(page, 500);
  await mainTop(page, 'candidates-selected', 520);
  await page.getByRole('button', { name: T.deleteSel }).first().click();
  await sleep(page, 800);
  await snap(page, 'delete-dialog', page.locator('.dlg').first(), { pad: 20 });
  await page.locator('.dlg').getByRole('button', { name: T.dryAction }).click();
  await sleep(page, 3000);
  await page.goto(BASE + '/?tab=candidates'); await sleep(page, 1500);
  // compact sidebar picture: low window, libraries unfolded under Candidates
  await page.setViewportSize({ width: 1440, height: 660 });
  await sleep(page, 600);
  await snap(page, 'sidebar', 'aside', { pad: 0 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await sleep(page, 600);
  for (const title of KEEP) {
    const btn = page.locator(`xpath=(//*[contains(normalize-space(text()),"${title}")]/ancestor::*[.//button[contains(.,"${T.never}")]])[last()]//button[contains(.,"${T.never}")]`).first();
    await btn.click();
    await sleep(page, 1200);
  }
  await page.goto(BASE + '/?tab=whitelist'); await sleep(page, 1300);
  await mainTop(page, 'whitelist', 290);
  await page.goto(BASE + '/?tab=logs'); await sleep(page, 1300);
  await mainTop(page, 'logs', 360);
  await page.goto(BASE + '/'); await sleep(page, 1500);
  await mainTop(page, 'dashboard', 520, true);

  // ---- admin tabs (those that do not depend on the Plex user status) ----
  await page.goto(BASE + '/?tab=admin'); await sleep(page, 1200);
  async function createUser(name, pw, role) {
    await page.locator('[data-hint="usr-create"]').click();
    await sleep(page, 600);
    const dlg = page.locator('.dlg');
    await dlg.locator('input').nth(0).fill(name);
    await dlg.locator('input[type=password]').nth(0).fill(pw);
    await dlg.locator('input[type=password]').nth(1).fill(pw);
    if (role === 'admin') await dlg.getByRole('button', { name: T.admin, exact: true }).first().click();
    await sleep(page, 400);
    if (name === 'anna') await snap(page, 'admin-user-create', dlg, { pad: 20 });
    await dlg.getByRole('button', { name: T.createAction }).click();
    await sleep(page, 1500);
  }
  await createUser('anna', 'StartPass1234', 'viewer');
  await createUser('ben', 'StartPass5678', 'admin');
  await page.goto(BASE + '/?tab=admin'); await sleep(page, 1500);
  await adminShot(page, 'admin-users');
  await page.goto(BASE + '/?tab=admin&section=plex-server'); await sleep(page, 1200);
  await page.getByRole('button', { name: T.test }).click(); await sleep(page, 1800);
  await page.evaluate(() => { const i = document.querySelector('main input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'http://192.168.1.10:32400'); });
  await adminShot(page, 'admin-plex-server');
  await page.goto(BASE + '/?tab=admin&section=deletion'); await sleep(page, 1200);
  await adminShot(page, 'admin-deletion');
  await page.goto(BASE + '/?tab=admin&section=paths'); await sleep(page, 1000);
  await page.getByRole('button', { name: T.addMap }).click();
  await sleep(page, 400);
  const inputs = page.locator('main input[type=text], main input:not([type])');
  await inputs.nth(0).fill('/data/movies');
  await inputs.nth(1).fill('/media/movies');
  await sleep(page, 300);
  await adminShot(page, 'admin-paths');
  await page.goto(BASE + '/?tab=admin&section=discord'); await sleep(page, 1200);
  await adminShot(page, 'admin-discord');
  await page.goto(BASE + '/?tab=admin&section=updates'); await sleep(page, 1200);
  await adminShot(page, 'admin-updates');
  await page.goto(BASE + '/?tab=admin&section=activity'); await sleep(page, 1500);
  await page.getByRole('button', { name: de ? 'Details ein- oder ausklappen' : 'Show or hide details' }).first().click().catch(() => console.log('no details toggle'));
  await sleep(page, 600);
  await adminShot(page, 'admin-activity', 12, 760);
  await browser.close();
}

if (PART === 'B') {
  // per-user state on, so the Plex user table shows the PIN row
  const { page, browser } = await start();
  await login(page);
  await page.goto(BASE + '/?tab=admin&section=rules'); await sleep(page, 1000);
  await page.getByRole('switch', { name: T.perUser }).click();
  await page.getByRole('button', { name: T.save, exact: true }).click();
  await sleep(page, 1500);
  await browser.close();
}

if (PART === 'C') {
  const { page, browser } = await start();
  await login(page);
  await page.goto(BASE + '/?tab=admin&section=plex-users'); await sleep(page, 1500);
  await adminShot(page, 'admin-plex-users', 12, 900);
  await page.goto(BASE + '/?tab=admin&section=rules'); await sleep(page, 1200);
  await adminShot(page, 'admin-rules');

  // ---- viewer session ----
  {
    const b2 = await chromium.launch();
    const c2 = await b2.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: de ? 'de-DE' : 'en-US', colorScheme: 'light' });
    await c2.addInitScript(({ lang }) => { localStorage.setItem('par-lang', lang); localStorage.setItem('par-theme', 'light'); localStorage.setItem('par-helper-intro', '1'); for (const s of ['dashboard', 'candidates', 'whitelist', 'logs']) localStorage.setItem('par-helper-hints:' + s, '1'); }, { lang: LANG });
    const p2 = await c2.newPage();
    await p2.goto(BASE + '/'); await p2.waitForSelector('input');
    await p2.locator('input').first().fill('anna');
    await p2.locator('input[type=password]').first().fill('StartPass1234');
    await p2.keyboard.press('Enter');
    await sleep(p2, 1800);
    await p2.locator('input[type=password]').nth(0).fill('StartPass1234');
    await p2.locator('input[type=password]').nth(1).fill('AnnaEigenes77x');
    await p2.locator('input[type=password]').nth(2).fill('AnnaEigenes77x');
    await sleep(p2, 400);
    await snap(p2, 'forced-password', '.auth-body', { pad: 28 });
    await p2.getByRole('button', { name: T.changePw }).click();
    await sleep(p2, 2200);
    await p2.goto(BASE + '/?tab=candidates'); await sleep(p2, 2000);
    await p2.screenshot({ path: `${DIR}/viewer-candidates.png` });
    await b2.close();
  }

  // ---- account ----
  await page.goto(BASE + '/?tab=account'); await sleep(page, 1200);
  await adminShot(page, 'account-password', 12, 5000, ACC);
  await page.goto(BASE + '/?tab=account&section=look'); await sleep(page, 1000);
  await adminShot(page, 'account-look', 12, 5000, ACC);
  await page.goto(BASE + '/?tab=account&section=2fa'); await sleep(page, 1000);
  await page.getByRole('button', { name: T.tfaStart }).click(); await sleep(page, 1500);
  await adminShot(page, 'account-2fa-setup', 12, 5000, ACC);
  const txt = await page.locator('main').innerText();
  const m = txt.match(/\b([A-Z2-7]{4}(?:[ -]?[A-Z2-7]{4}){3,})\b/);
  const secret = m[1];
  await page.getByLabel(T.sixDigit).fill(totp(secret));
  await page.getByRole('button', { name: T.tfaActivate }).click(); await sleep(page, 2000);
  // The recovery page is taller than its card: include the confirm button in the crop.
  {
    // The page scrolls inside the app shell, so grow the viewport until the whole card is visible.
    await page.setViewportSize({ width: 1440, height: 1600 }); await sleep(page, 800);
    const btn = await page.getByRole('button', { name: T.codesDone }).boundingBox();
    const tabs = await page.locator(ACC).boundingBox();
    const pad = 12;
    const x = Math.max(0, tabs.x - pad), y = Math.max(0, tabs.y - pad);
    const w = Math.max(tabs.width, btn.x + btn.width - tabs.x) + 2 * pad;
    await page.screenshot({ path: `${DIR}/account-recovery.png`, fullPage: true, clip: { x, y, width: Math.max(w, 1170), height: btn.y + btn.height + pad - y } });
    await page.setViewportSize({ width: 1440, height: 900 }); await sleep(page, 500);
  }
  const codes = (await page.locator('main').innerText()).match(/\b[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}\b/g) ?? [];
  console.log('recovery codes', codes.length);
  await page.getByRole('button', { name: T.codesDone }).click(); await sleep(page, 1200);
  await adminShot(page, 'account-2fa-active', 12, 5000, ACC);
  // user menu
  await page.locator('aside').getByText(ADMIN).first().click();
  await sleep(page, 600);
  if (await page.locator('.ug-menu').count()) await snap(page, 'user-menu', page.locator('.ug-menu'), { pad: 40 });
  else console.log('no user menu');
  await page.keyboard.press('Escape');

  // ---- sign-in screens ----
  await page.getByRole('button', { name: T.signOut }).first().click();
  await sleep(page, 1500);
  await snap(page, 'login', '.auth-body', { pad: 28 });
  await page.locator('input').first().fill(ADMIN);
  await page.locator('input[type=password]').first().fill(PW);
  await page.keyboard.press('Enter');
  await sleep(page, 1500);
  await snap(page, 'twofactor', '.auth-body', { pad: 28 });
  await page.getByText(T.useRecovery).click();
  await sleep(page, 700);
  await page.locator('input').first().fill(codes[0]);
  await sleep(page, 300);
  await snap(page, 'recovery-login', '.auth-body', { pad: 28 });
  await page.keyboard.press('Enter');
  await sleep(page, 1800);
  console.log('final url', page.url());
  await browser.close();
}
