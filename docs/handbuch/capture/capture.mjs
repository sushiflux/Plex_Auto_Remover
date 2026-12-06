// Regenerates all manual screenshots (and the two README / Unraid screenshots) from a demo instance.
//
//   node docs/handbuch/capture/capture.mjs <published-app-dir> [de|en|both]
//
// <published-app-dir> is a `dotnet publish` output that contains the built web UI in wwwroot.
// Needs: Node 22+, the .NET runtime, Docker (Playwright runs in the official image).
// Everything is made up: a fake Plex server with public-domain and invented titles, fake users, a throw-away config folder.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const appDir = path.resolve(process.argv[2] ?? '');
const which = process.argv[3] ?? 'both';
const IMAGE = 'mcr.microsoft.com/playwright:v1.65.1-noble';
if (!process.argv[2] || !fs.existsSync(path.join(appDir, 'PlexAutoRemover.dll'))) {
  console.error('Usage: node capture.mjs <published-app-dir> [de|en|both]');
  process.exit(1);
}
const LANGS = which === 'both' ? ['en', 'de'] : [which];
const PORTS = { de: Number(process.env.CAPTURE_PORT_DE ?? 5280), en: Number(process.env.CAPTURE_PORT_EN ?? 5281) };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}
function docker(script, env) {
  const args = ['run', '--rm', '-v', `${here}:/work`, '-w', '/work'];
  for (const [k, v] of Object.entries(env)) args.push('-e', `${k}=${v}`);
  args.push(IMAGE, 'sh', '-c', `[ -d node_modules/playwright ] || npm install --no-save --no-package-lock --silent playwright@1.65.1; node ${script}`);
  const r = spawnSync('docker', args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${script} failed (exit ${r.status})`);
}
async function waitFor(url) {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ } await sleep(500); }
  throw new Error('app did not start: ' + url);
}
const referenced = (lang) => {
  const md = fs.readFileSync(path.join(here, '..', lang, lang === 'de' ? 'HANDBUCH.md' : 'HANDBOOK.md'), 'utf8');
  return [...md.matchAll(/\(bilder\/([a-z0-9-]+\.png)\)/g)].map((m) => m[1]);
};

for (const lang of LANGS) {
  console.log(`\n=== ${lang} ===`);
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), `par-capture-${lang}-`));
  const fakePort = await freePort();
  const appPort = PORTS[lang];
  const fake = spawn(process.execPath, [path.join(here, 'fake-plex.js'), String(fakePort), lang], { stdio: 'inherit' });
  const app = spawn('dotnet', ['PlexAutoRemover.dll', '--urls', `http://127.0.0.1:${appPort}`], {
    cwd: appDir, stdio: 'ignore',
    env: { ...process.env, CONFIG_DIR: cfg, ALLOWED_HOSTS: 'localhost,127.0.0.1,host.docker.internal' },
  });
  try {
    await waitFor(`http://127.0.0.1:${appPort}/api/health`);
    const code = fs.readFileSync(path.join(cfg, 'setup-code.txt'), 'utf8').trim();
    const env = { BASE: `http://host.docker.internal:${appPort}`, LANG_ID: lang, CODE: code, FAKE: `http://127.0.0.1:${fakePort}` };
    fs.rmSync(path.join(here, 'out', lang), { recursive: true, force: true });
    docker('1-setup.mjs', env);
    const dbFile = path.join(cfg, 'plex-auto-remover.db');
    docker('2-shots.mjs', { ...env, PART: 'A' });
    docker('2-shots.mjs', { ...env, PART: 'B' });
    spawnSync(process.execPath, [path.join(here, 'patch-db.mjs'), dbFile], { stdio: 'inherit' });
    docker('2-shots.mjs', { ...env, PART: 'C' });

    const target = path.join(here, '..', lang, 'bilder');
    fs.mkdirSync(target, { recursive: true });
    for (const f of referenced(lang)) fs.copyFileSync(path.join(here, 'out', lang, f), path.join(target, f));
    if (lang === 'en') {
      const shots = path.join(here, '..', '..', 'screenshots');
      for (const f of ['dashboard.png', 'candidates.png']) fs.copyFileSync(path.join(here, 'out', lang, f), path.join(shots, f));
    }
  } finally {
    app.kill();
    fake.kill();
    await sleep(1000);
    try { fs.rmSync(cfg, { recursive: true, force: true }); } catch { /* still locked, harmless */ }
  }
}
console.log('\nDone. Review the images, then rebuild the manuals: node scripts/build-docs.mjs');
