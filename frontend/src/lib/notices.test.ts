import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { strings } from '../i18n';
import type { Notice } from '../types';
import { NOTICE_CODES, hasNoticeText, readNotice, renderNotice } from './notices';

/** The rows of the table "Notices: codes, params and texts" in backend/API.md: the server's side of the contract. */
interface Row {
  code: string;
  variant: [string, string] | null;
  params: string[];
  withCause: boolean;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const API = readFileSync(path.resolve(here, '../../../backend/API.md'), 'utf8');

function tableRows(): Row[] {
  const start = API.indexOf('## Notices: codes, params and texts');
  const rest = API.slice(start + 10);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  const rows: Row[] = [];
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    // | `code` | variant | params | appears in | German text |   (the first and last cell are empty)
    const code = cells[1]?.match(/^`([a-z0-9_]+)`$/)?.[1];
    if (!code || cells.length < 6) continue;
    const v = cells[2].match(/^`([A-Za-z]+)=([A-Za-z_]+)`$/);
    rows.push({
      code,
      variant: v ? [v[1], v[2]] : null,
      params: [...cells[3].replace(/\(\+ `cause`\)/, '').matchAll(/`([A-Za-z]+)`/g)].map((m) => m[1]),
      withCause: cells[3].includes('`cause`'),
    });
  }
  return rows;
}

const rows = tableRows();
const en = strings.en;
const notice = (code: string | null, params: Record<string, string> = {}, message = 'DEUTSCH', cause?: Notice): Notice => ({ code, message, params, cause });

describe('the notice table of backend/API.md', () => {
  it('was found and has the expected size', () => {
    expect(rows.length).toBeGreaterThan(80);
  });

  it('lists exactly the codes the frontend renderer has English texts for (NOTICE_CODES)', () => {
    const inTable = [...new Set(rows.map((r) => r.code))].sort();
    expect(inTable.filter((c) => !NOTICE_CODES.includes(c)), 'codes in the table without a frontend text').toEqual([]);
    expect([...NOTICE_CODES].filter((c) => !inTable.includes(c)).sort(), 'frontend texts for codes that are not in the table').toEqual([]);
  });

  it.each(rows.map((r) => [`${r.code}${r.variant ? ` ${r.variant.join('=')}` : ''}`, r] as const))('%s has its own English text with the params the table names', (_name, row) => {
    const params: Record<string, string> = Object.fromEntries(row.params.map((p) => [p, `<${p}>`]));
    if (row.variant) params[row.variant[0]] = row.variant[1];
    const cause = row.withCause ? notice('no_plex_guid', {}, 'URSACHE') : undefined;
    const n = notice(row.code, params, 'DEUTSCH', cause);
    expect(hasNoticeText(n, en), 'no English text for this code, variant and parameter set').toBe(true);
    const text = renderNotice(n, 'en', en);
    expect(text).not.toBe('DEUTSCH');
    expect(text).not.toMatch(/\{\w+\}/); // no placeholder left over
  });
});

describe('renderNotice', () => {
  it('German is the server message as it is', () => {
    expect(renderNotice(notice('recently_watched', { basis: 'viewed', days: '3', threshold: '180' }, 'Zuletzt vor 3 Tag(en)'), 'de', strings.de)).toBe('Zuletzt vor 3 Tag(en)');
  });

  it('renders a nested cause into the outer text: plex_history_unavailable with a timeout', () => {
    const cause = notice('plex_unreachable', { kind: 'timeout', origin: 'http://plex:32400', action: 'read_history' });
    const outer = notice('plex_history_unavailable', {}, 'DE', cause);
    expect(renderNotice(outer, 'en', en)).toBe(
      'Plex server at http://plex:32400 did not answer in time (reading playback history). Without the history it is not possible to tell what other users have watched; the operation was aborted.',
    );
  });

  it('picks the plex_unreachable variant by kind', () => {
    const base = { origin: 'http://plex:32400', action: 'test_connection' };
    expect(renderNotice(notice('plex_unreachable', { ...base, kind: 'unreachable' }), 'en', en)).toContain('cannot be reached (connection test)');
    expect(renderNotice(notice('plex_unreachable', { ...base, kind: 'httpError', httpStatus: '503' }), 'en', en)).toBe('Plex answered with HTTP 503 (connection test).');
  });

  it('recently_watched: basis viewed versus added', () => {
    const p = { days: '12', threshold: '180' };
    expect(renderNotice(notice('recently_watched', { ...p, basis: 'viewed' }), 'en', en)).toBe('Last watched 12 day(s) ago (threshold 180 days).');
    expect(renderNotice(notice('recently_watched', { ...p, basis: 'added' }), 'en', en)).toBe('Only added 12 day(s) ago (threshold 180 days).');
  });

  it('user_state_unavailable scope=item inserts the cause without its final full stop ({causeTrim})', () => {
    const cause = notice('home_pin_required', {}, 'DE-URSACHE');
    const text = renderNotice(notice('user_state_unavailable', { scope: 'item', user: 'anna' }, 'DE', cause), 'en', en);
    expect(text).toBe(
      'The watch state of “anna” cannot be read right now (This Home user is protected by a PIN. Please enter the PIN). Not deleted so that a started play is not overlooked; please try again later.',
    );
  });

  it('user_state_unavailable scope=batch lists the users', () => {
    expect(renderNotice(notice('user_state_unavailable', { scope: 'batch', users: 'anna, ben' }), 'en', en)).toContain('The watch state of anna, ben cannot be read right now.');
  });

  it('plex_item_changed with and without differing GUIDs', () => {
    const p = { ratingKey: '101', nowTitle: 'B', nowType: 'show', scanTitle: 'A', scanType: 'movie' };
    const plain = renderNotice(notice('plex_item_changed', p), 'en', en);
    expect(plain).toBe('The Plex key 101 no longer points to the same item: now “B” (show), at scan time “A” (movie). Not deleted; please scan again.');
    const guid = renderNotice(notice('plex_item_changed', { ...p, guidDiffers: 'true', nowGuid: 'g2', scanGuid: 'g1' }), 'en', en);
    expect(guid).toContain('(show, GUID g2)');
    expect(guid).toContain('(movie, GUID g1)');
  });

  it('users_history_only_enable_setting names the setting by its English label and the place in the UI', () => {
    const text = renderNotice(notice('users_history_only_enable_setting', { count: '2', setting: 'perUserStateEnabled' }), 'en', en);
    expect(text).toContain('For 2 users');
    expect(text).toContain(en.rules.perUserState);
    expect(text).toContain(en.nav.admin);
  });

  it('falls back to the German message for a missing code, an unknown code and a missing parameter', () => {
    expect(renderNotice(notice(null, {}, 'Alter Eintrag'), 'en', en)).toBe('Alter Eintrag');
    expect(renderNotice(notice('some_future_code', { a: '1' }, 'Neuer Text'), 'en', en)).toBe('Neuer Text');
    expect(renderNotice(notice('recently_watched', { basis: 'viewed', days: '3' }, 'Fehlender Parameter'), 'en', en)).toBe('Fehlender Parameter');
    // a cause is needed but absent
    expect(renderNotice(notice('plex_history_unavailable', {}, 'Ohne Ursache'), 'en', en)).toBe('Ohne Ursache');
  });
});

describe('readNotice', () => {
  it('reads the shape of an error body or a nested cause and turns params into text', () => {
    const n = readNotice({ code: 'candidate_not_found', message: 'Kandidat #7 wurde nicht gefunden.', params: { id: 7 }, cause: { message: 'x', params: {} } });
    expect(n).toMatchObject({ code: 'candidate_not_found', params: { id: '7' }, cause: { code: null, message: 'x' } });
  });
  it('refuses anything without a message', () => {
    expect(readNotice(null)).toBeUndefined();
    expect(readNotice({ code: 'x' })).toBeUndefined();
    expect(readNotice('text')).toBeUndefined();
  });
});
