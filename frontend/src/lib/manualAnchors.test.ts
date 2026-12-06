import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_SECTIONS, ADMIN_SECTIONS, PAGES, parseRoute } from './router';
import { MANUAL_ANCHORS, SCREEN_ANCHORS, manualAnchorFor, manualUrl, screenIdFor } from './manualAnchors';

/** The ids the documentation build publishes as named destinations of both manuals. */
const here = path.dirname(fileURLToPath(import.meta.url));
const published: string[] = JSON.parse(readFileSync(path.resolve(here, '../../../docs/handbuch/anchors.json'), 'utf8')).anchors;

describe('manual anchors', () => {
  it('maps every screen to an id that is in MANUAL_ANCHORS', () => {
    const known = new Set<string>(MANUAL_ANCHORS);
    for (const [screen, anchor] of Object.entries(SCREEN_ANCHORS)) expect(known.has(anchor), `${screen} -> ${anchor}`).toBe(true);
  });

  it('keeps MANUAL_ANCHORS identical to the ids of docs/handbuch/anchors.json (no extra, none missing)', () => {
    expect([...MANUAL_ANCHORS].sort()).toEqual([...published].sort());
  });

  it('knows the setup section ("einrichtung"): in the manual and used by the first-setup screen', () => {
    expect(published).toContain('einrichtung');
    expect(MANUAL_ANCHORS).toContain('einrichtung');
    expect(SCREEN_ANCHORS.setup).toBe('einrichtung');
  });

  it('has no duplicate ids', () => {
    expect(new Set(MANUAL_ANCHORS).size).toBe(MANUAL_ANCHORS.length);
    expect(new Set(published).size).toBe(published.length);
  });

  it('uses only anchors that belong to some screen (no orphan in the list)', () => {
    const used = new Set(Object.values(SCREEN_ANCHORS));
    for (const anchor of MANUAL_ANCHORS) expect(used.has(anchor), `${anchor} is not used by any screen`).toBe(true);
  });

  it('covers every page, administration tab and account tab of the router', () => {
    const route = (qs: string) => parseRoute(new URLSearchParams(qs));
    for (const page of PAGES.filter((p) => p !== 'admin' && p !== 'account')) {
      expect(manualAnchorFor(route(page === 'dashboard' ? '' : `tab=${page}`)), page).not.toBeNull();
    }
    for (const section of ADMIN_SECTIONS) expect(manualAnchorFor(route(`tab=admin&section=${section}`)), `admin:${section}`).not.toBeNull();
    for (const section of ACCOUNT_SECTIONS) expect(manualAnchorFor(route(`tab=account&section=${section}`)), `account:${section}`).not.toBeNull();
  });

  it('builds screen ids and URLs the way the manual dialog expects', () => {
    expect(screenIdFor(parseRoute(new URLSearchParams('tab=admin')))).toBe('admin:users');
    expect(screenIdFor(parseRoute(new URLSearchParams('tab=nonsense')))).toBeNull();
    expect(manualUrl('de', 'konto')).toBe('/api/manual/de#nameddest=konto');
    expect(manualUrl('en', null)).toBe('/api/manual/en');
  });
});
