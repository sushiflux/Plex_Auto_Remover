import { chromium } from 'playwright';
import fs from 'node:fs';
export const BASE = process.env.BASE, LANG = process.env.LANG_ID, CODE = process.env.CODE;
export const FAKE = process.env.FAKE; // plex url as seen from the app
export const PW = LANG === 'de' ? 'Sonnenblume4242' : 'Sunflower4242';
export const ADMIN = 'mira.admin';
export const DIR = `/work/out/${LANG}`;
fs.mkdirSync(DIR, { recursive: true });
export async function start({ scale = 2, w = 1440, h = 900, helper = true } = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, locale: LANG === 'de' ? 'de-DE' : 'en-US', colorScheme: 'light' });
  await ctx.addInitScript(({ lang, helper }) => {
    localStorage.setItem('par-lang', lang); localStorage.setItem('par-theme', 'light');
    if (!helper) return;
    localStorage.setItem('par-helper-intro', '1');
    for (const s of ['dashboard','candidates','whitelist','logs','account:password','account:2fa','account:look','admin:users','admin:plex-users','admin:plex-server','admin:rules','admin:deletion','admin:paths','admin:discord','admin:updates','admin:activity']) localStorage.setItem('par-helper-hints:' + s, '1');
  }, { lang: LANG, helper });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  return { browser, ctx, page };
}
export async function login(page, code2fa) {
  await page.goto(BASE + '/');
  await page.waitForSelector('input');
  await page.locator('input').first().fill(ADMIN);
  await page.locator('input[type=password]').first().fill(PW);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
}
export async function snap(page, name, target, opts = {}) {
  const pad = opts.pad ?? 0;
  const p = `${opts.dir ?? DIR}/${name}.png`;
  if (!target) { await page.screenshot({ path: p }); return; }
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  const box = await loc.boundingBox();
  await page.screenshot({ path: p, fullPage: true, clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + 2 * pad, height: box.height + 2 * pad } });
}

export const T = LANG === 'de' ? {
  test: 'Verbindung testen', save: 'Speichern', reload: 'Von Plex neu laden', scan: 'Jetzt scannen', dry: 'Dry-Run-Modus', perUser: 'Eigenen Wiedergabestatus pro Benutzer lesen (plex.tv)',
  addMap: 'Zuordnung hinzufügen', createUser: 'Benutzer anlegen', createAction: 'Benutzer anlegen', viewer: 'Betrachter', admin: 'Admin', next: 'Weiter', createAccount: 'Konto anlegen',
  never: 'Nie löschen', signIn: 'Anmelden', userName: 'Benutzername', startPw: 'Startpasswort', repeatPw: 'Neues Passwort wiederholen', newPw: 'Neues Passwort', curPw: 'Aktuelles Passwort', changePw: 'Passwort ändern',
  tfaStart: 'Einrichtung starten', tfaActivate: 'Zwei-Faktor aktivieren', codesDone: 'Ich habe die Codes gespeichert', confirm: 'Bestätigen', useRecovery: 'Wiederherstellungscode verwenden', code: 'Code', recoveryLabel: 'Wiederherstellungscode',
  selectAll: 'Alle auswählen', deleteSel: 'Auswahl löschen', dryAction: 'Dry-Run ausführen', cancel: 'Abbrechen', grid: 'Kacheln', list: 'Liste', webUrl: 'Web-UI-URL für den Link in Discord (optional)', sixDigit: '6-stelliger Code',
  tabAccPw: 'Passwort', tab2fa: 'Zwei-Faktor', tabLook: 'Darstellung', signOut: 'Abmelden', userMenu: 'Benutzermenü',
} : {
  test: 'Test connection', save: 'Save', reload: 'Reload from Plex', scan: 'Scan now', dry: 'Dry-run mode', perUser: "Read each user's own watch state (plex.tv)",
  addMap: 'Add mapping', createUser: 'Create user', createAction: 'Create user', viewer: 'Viewer', admin: 'Admin', next: 'Next', createAccount: 'Create account',
  never: 'Never delete', signIn: 'Sign in', userName: 'User name', startPw: 'Initial password', repeatPw: 'Repeat new password', newPw: 'New password', curPw: 'Current password', changePw: 'Change password',
  tfaStart: 'Start setup', tfaActivate: 'Activate two-factor', codesDone: 'I have saved the codes', confirm: 'Confirm', useRecovery: 'Use a recovery code', code: 'Code', recoveryLabel: 'Recovery code',
  selectAll: 'Select all', deleteSel: 'Delete selected', dryAction: 'Run dry-run', cancel: 'Cancel', grid: 'Grid', list: 'List', webUrl: 'Web UI URL for the Discord link (optional)', sixDigit: '6-digit code',
  tabAccPw: 'Password', tab2fa: 'Two-factor', tabLook: 'Appearance', signOut: 'Sign out', userMenu: 'User menu',
};

/** Screenshot of the admin tab bar plus the tab content below it. */
export async function adminShot(page, name, pad = 12, maxH = 5000, sel = '[data-hint="tabs"]') {
  const r = await page.evaluate((s) => {
    const tabs = document.querySelector(s);
    const rects = [tabs.getBoundingClientRect()];
    for (let el = tabs.nextElementSibling; el; el = el.nextElementSibling) { const b = el.getBoundingClientRect(); if (b.height > 0) rects.push(b); }
    const x1 = Math.min(...rects.map((b) => b.left)), y1 = Math.min(...rects.map((b) => b.top));
    const x2 = Math.max(...rects.map((b) => b.right)), y2 = Math.max(...rects.map((b) => b.bottom));
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }, sel);
  await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true, clip: { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + 2 * pad, height: Math.min(r.h, maxH) + 2 * pad } });
}
export const sleep = (page, ms = 900) => page.waitForTimeout(ms);
