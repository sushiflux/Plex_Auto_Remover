import { expect, type Locator, type Page } from '@playwright/test';

/** Position and size of one element. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Snapshot = Record<string, Box | null | number>;

async function box(locator: Locator): Promise<Box | null> {
  if ((await locator.count()) === 0) return null;
  const b = await locator.first().boundingBox();
  return b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
}

/**
 * Position and size of the named elements plus the page width (scroll width of the document and of the main scroll area),
 * the data behind every "nothing moves" check. A missing element is recorded as null, so it appearing or disappearing
 * counts as a change too.
 */
export async function snapshot(page: Page, targets: Record<string, Locator>): Promise<Snapshot> {
  const out: Snapshot = {};
  for (const [name, locator] of Object.entries(targets)) out[name] = await box(locator);
  out['page width'] = await page.evaluate(() => document.documentElement.scrollWidth);
  return out;
}

/** Waits until the layout has stopped changing (entrance animations), then returns the stable snapshot. */
export async function settledSnapshot(page: Page, targets: Record<string, Locator>): Promise<Snapshot> {
  let previous = '';
  let latest: Snapshot = {};
  await expect
    .poll(
      async () => {
        latest = await snapshot(page, targets);
        const current = JSON.stringify(latest);
        const same = current === previous;
        previous = current;
        return same;
      },
      { message: 'layout did not settle', intervals: [150, 150, 250, 250, 500] },
    )
    .toBe(true);
  return latest;
}

const TOLERANCE = 0.5;

/** Differences between two snapshots, one readable line each; empty when nothing moved or changed size. */
export function diff(before: Snapshot, after: Snapshot): string[] {
  const lines: string[] = [];
  for (const name of Object.keys(before)) {
    const a = before[name];
    const b = after[name];
    if (typeof a === 'number' || typeof b === 'number') {
      if (a !== b) lines.push(`${name}: ${String(a)} -> ${String(b)}`);
      continue;
    }
    if (a === null || b === null) {
      if (a !== b) lines.push(`${name}: ${a ? 'present' : 'absent'} -> ${b ? 'present' : 'absent'}`);
      continue;
    }
    const moved = Math.abs(a.x - b.x) > TOLERANCE || Math.abs(a.y - b.y) > TOLERANCE;
    const resized = Math.abs(a.w - b.w) > TOLERANCE || Math.abs(a.h - b.h) > TOLERANCE;
    if (moved || resized) {
      lines.push(`${name}: ${fmt(a)} -> ${fmt(b)}${moved ? ' (moved)' : ''}${resized ? ' (resized)' : ''}`);
    }
  }
  return lines;
}

const fmt = (b: Box) => `x${b.x.toFixed(1)} y${b.y.toFixed(1)} ${b.w.toFixed(1)}x${b.h.toFixed(1)}`;

/** Asserts that nothing in `after` differs from `before`; the failure message lists every element that moved. */
export function expectUnmoved(before: Snapshot, after: Snapshot, what: string): void {
  expect(diff(before, after), `layout changed when ${what}`).toEqual([]);
}

// ---------------------------------------------------------------- whole-screen snapshots

/** Elements that carry layout: everything a reader sees or touches, and the reserved message slots. */
export const LAYOUT_SELECTOR = [
  'h1', 'h2', 'h3', 'label', 'input', 'textarea', 'select',
  'button', 'a[href]', '[role=tab]', '[role=switch]', '[role=radio]',
  '.hint', '.rules', '.rules li', '.field-label', '.card', '.feat', '.auth-ver', '.steps', '.seg',
  '.sub', '.pathbox', '.warn-box', '.tag', '.chip', 'table', 'tr', 'td', 'th',
].join(',');

export interface NamedBox extends Box {
  name: string;
}

/**
 * Position (in content coordinates, so scrolling does not count as moving) and size of every layout element below
 * `root`, in document order. Elements inside `exclude` (overlay layers that are meant to float) are left out.
 */
export async function pageBoxes(page: Page, opts: { root?: string; exclude?: string } = {}): Promise<NamedBox[]> {
  return page.evaluate(
    ({ root, selector, exclude }) => {
      const rootEl = document.querySelector(root) ?? document.body;
      const textual = new Set(['h1', 'h2', 'h3', 'label', 'button', 'a']);
      const out: NamedBox[] = [];
      const counts = new Map<string, number>();
      for (const el of Array.from(rootEl.querySelectorAll<HTMLElement>(selector))) {
        if (exclude && el.closest(exclude)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        // Content coordinates: scrolling must not count as moving. A sticky or fixed element does not travel with the
        // content, so it is measured from the top-left corner of its sticky/fixed ancestor instead (its own size and
        // everything inside it still count; where the header sits on screen depends on the scroll offset, not on a message).
        let dx = 0;
        let dy = 0;
        let anchor: HTMLElement | null = null;
        for (let p: HTMLElement | null = el; p; p = p.parentElement) {
          const position = getComputedStyle(p).position;
          if (position === 'sticky' || position === 'fixed') {
            anchor = p;
            break;
          }
        }
        if (anchor) {
          const a = anchor.getBoundingClientRect();
          dx = -a.x;
          dy = -a.y;
        } else {
          for (let p: HTMLElement | null = el.parentElement; p; p = p.parentElement) {
            dx += p.scrollLeft;
            dy += p.scrollTop;
          }
        }
        const tag = el.tagName.toLowerCase();
        const label = textual.has(tag) ? (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\d+/g, '#').trim().slice(0, 28) : '';
        // List items change their class with their state (ok/bad): name them by tag only.
        const cls = tag === 'li' ? '' : typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '';
        const base = `${tag}.${cls || '-'}${label ? ` "${label}"` : ''}`;
        const n = (counts.get(base) ?? 0) + 1;
        counts.set(base, n);
        out.push({ name: `${base} #${n}`, x: r.x + dx, y: r.y + dy, w: r.width, h: r.height });
      }
      return out;
    },
    { root: opts.root ?? 'body', selector: LAYOUT_SELECTOR, exclude: opts.exclude ?? '[data-testid=notice-layer]' },
  );
}

/** Differences between two whole-screen snapshots (an element appearing or disappearing counts). */
export function diffBoxes(before: NamedBox[], after: NamedBox[]): string[] {
  const lines: string[] = [];
  const index = new Map(after.map((b) => [b.name, b]));
  const seen = new Set<string>();
  for (const a of before) {
    const b = index.get(a.name);
    seen.add(a.name);
    if (!b) {
      lines.push(`${a.name}: disappeared`);
      continue;
    }
    const moved = Math.abs(a.x - b.x) > TOLERANCE || Math.abs(a.y - b.y) > TOLERANCE;
    const resized = Math.abs(a.w - b.w) > TOLERANCE || Math.abs(a.h - b.h) > TOLERANCE;
    if (moved || resized) lines.push(`${a.name}: ${fmt(a)} -> ${fmt(b)}${moved ? ' (moved)' : ''}${resized ? ' (resized)' : ''}`);
  }
  for (const b of after) if (!seen.has(b.name)) lines.push(`${b.name}: appeared`);
  return lines;
}

/** Waits until the whole screen stopped changing, then returns it. */
export async function settledBoxes(page: Page, opts: { root?: string; exclude?: string } = {}): Promise<NamedBox[]> {
  let previous = '';
  let latest: NamedBox[] = [];
  await expect
    .poll(
      async () => {
        latest = await pageBoxes(page, opts);
        const current = JSON.stringify(latest);
        const same = current === previous;
        previous = current;
        return same;
      },
      { message: 'screen did not settle', intervals: [150, 150, 250, 250, 500] },
    )
    .toBe(true);
  return latest;
}

/** Asserts the screen looks the same as before apart from `allowed` element names (the thing that deliberately changed). */
export function expectScreenUnmoved(before: NamedBox[], after: NamedBox[], what: string, allowed: RegExp[] = []): void {
  const lines = diffBoxes(before, after).filter((l) => !allowed.some((re) => re.test(l)));
  // soft: the test goes on, so one run lists every step that moved something
  expect.soft(lines, `layout changed when ${what}`).toEqual([]);
}
