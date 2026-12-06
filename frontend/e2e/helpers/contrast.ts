import { expect, type Page } from '@playwright/test';

/**
 * WCAG contrast measured on the real page with getComputedStyle, never from a hardcoded colour table.
 * Text: 4.5:1 (3:1 for large text: 24 px, or 18.66 px and bold). Meaningful UI parts (input borders, toggles): 3:1.
 * The effective background of an element is composed from its ancestors' background colours.
 */
export interface Finding {
  kind: 'text' | 'ui';
  what: string;
  ratio: number;
  required: number;
  fg: string;
  bg: string;
}

export interface ScanResult {
  checked: number;
  skipped: number;
  findings: Finding[];
}

/** Scans every visible text and the input/toggle borders below `root` (default: the whole page). */
export async function scanContrast(page: Page, root = 'body'): Promise<ScanResult> {
  return page.evaluate((rootSelector) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    type RGBA = [number, number, number, number];

    const viaCanvas = (css: string): RGBA => {
      const paint = (backdrop: string) => {
        ctx.fillStyle = backdrop;
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data;
      };
      const onBlack = paint('#000');
      const onWhite = paint('#fff');
      const a = 1 - (onWhite[0] - onBlack[0]) / 255;
      return a <= 0 ? [0, 0, 0, 0] : [Math.round(onBlack[0] / a), Math.round(onBlack[1] / a), Math.round(onBlack[2] / a), a];
    };
    const parse = (css: string): RGBA => {
      const m = css.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
      if (m) {
        const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
        return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), alpha];
      }
      return viaCanvas(css);
    };
    const over = (top: RGBA, base: [number, number, number]): [number, number, number] => [
      top[0] * top[3] + base[0] * (1 - top[3]),
      top[1] * top[3] + base[1] * (1 - top[3]),
      top[2] * top[3] + base[2] * (1 - top[3]),
    ];
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = (c: [number, number, number]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const ratio = (a: [number, number, number], b: [number, number, number]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const hex = (c: [number, number, number]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

    /** Opaque colour behind an element, or null when a gradient or image makes it unknowable. */
    const backdrop = (el: Element): [number, number, number] | null => {
      const layers: RGBA[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage !== 'none') return null;
        const bg = parse(cs.backgroundColor);
        if (bg[3] > 0) {
          layers.push(bg);
          if (bg[3] >= 1) break;
        }
      }
      let base: [number, number, number] = [255, 255, 255];
      for (const layer of layers.reverse()) base = over(layer, base);
      return base;
    };
    const opacityOf = (el: Element) => {
      let o = 1;
      for (let n: Element | null = el; n; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
      return o;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      for (let n: Element | null = el; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.visibility === 'hidden' || cs.display === 'none') return false;
      }
      return true;
    };
    const describe = (el: Element) => {
      const tag = el.tagName.toLowerCase();
      const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${tag}${cls ? '.' + cls : ''} "${text}"`;
    };

    const rootEl = document.querySelector(rootSelector) ?? document.body;
    const findings: Finding[] = [];
    const seen = new Set<string>();
    let checked = 0;
    let skipped = 0;
    const add = (f: Finding) => {
      const key = `${f.kind}|${f.fg}|${f.bg}|${f.what.split(' "')[0]}`;
      if (seen.has(key)) return;
      seen.add(key);
      findings.push(f);
    };

    for (const el of [rootEl, ...Array.from(rootEl.querySelectorAll('*'))]) {
      if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) continue;
      // native checkboxes and radio buttons are drawn by the browser from the accent colour, not by a border we set
      if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) continue;
      if (el.closest('[aria-hidden=true], .sr-only, script, style') && !(el instanceof HTMLInputElement)) continue;
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);

      // ---- text
      const hasText = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      const isField = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if (hasText || isField) {
        if (el.closest('[disabled]:not(div)') || (el as HTMLInputElement).disabled) {
          skipped += 1;
        } else if (opacityOf(el) < 0.99) {
          skipped += 1;
        } else {
          const bg = backdrop(el);
          if (!bg) {
            skipped += 1;
          } else {
            const targets: Array<{ css: string; what: string }> = [];
            if (hasText || (isField && (el as HTMLInputElement).value !== '')) targets.push({ css: cs.color, what: describe(el) });
            if (isField && (el as HTMLInputElement).placeholder) targets.push({ css: getComputedStyle(el, '::placeholder').color, what: `placeholder of ${describe(el)}` });
            const size = parseFloat(cs.fontSize);
            const bold = parseInt(cs.fontWeight, 10) >= 700;
            const required = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
            for (const t of targets) {
              const fgRaw = parse(t.css);
              const fg = over(fgRaw, bg);
              const r = ratio(fg, bg);
              checked += 1;
              if (r < required) add({ kind: 'text', what: t.what, ratio: Math.round(r * 100) / 100, required, fg: hex(fg), bg: hex(bg) });
            }
          }
        }
      }

      // ---- meaningful UI parts: the border of a field and the track of a toggle against what is behind them
      const isToggle = el.getAttribute('role') === 'switch';
      if (isField || isToggle || el instanceof HTMLSelectElement) {
        const parent = el.parentElement;
        const bg = parent ? backdrop(parent) : null;
        if (!bg) {
          skipped += 1;
          continue;
        }
        const partCss = isToggle ? cs.backgroundColor : cs.borderTopColor;
        const part = over(parse(partCss), bg);
        const r = ratio(part, bg);
        checked += 1;
        if (r < 3) add({ kind: 'ui', what: `${isToggle ? 'toggle track' : 'field border'} of ${describe(el)}`, ratio: Math.round(r * 100) / 100, required: 3, fg: hex(part), bg: hex(bg) });
      }
    }
    return { checked, skipped, findings };
  }, root);
}

/** Fails with every finding listed (selector, ratio, colours). */
export function expectNoFindings(result: ScanResult, where: string): void {
  expect(result.checked, `${where}: nothing was checked`).toBeGreaterThan(0);
  const lines = result.findings.map((f) => `${f.kind} ${f.ratio}:1 < ${f.required}:1  ${f.fg} on ${f.bg}  ${f.what}`);
  expect(lines, `${where}: contrast below WCAG (${result.checked} checked, ${result.skipped} skipped)`).toEqual([]);
}

/** Contrast of the named design tokens, read from the page's CSS variables. */
export async function tokenPairs(page: Page, pairs: Array<{ name: string; fg: string; bg: string; min: number }>): Promise<Finding[]> {
  return page.evaluate((list) => {
    const root = getComputedStyle(document.documentElement);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const rgb = (token: string): [number, number, number, number] => {
      const raw = root.getPropertyValue(token).trim() || token;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 1, 1);
      const black = (ctx.fillStyle = raw, ctx.fillRect(0, 0, 1, 1), Array.from(ctx.getImageData(0, 0, 1, 1).data));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = raw;
      ctx.fillRect(0, 0, 1, 1);
      const white = Array.from(ctx.getImageData(0, 0, 1, 1).data);
      const a = Math.max(0.0001, 1 - (white[0] - black[0]) / 255);
      return [Math.round(black[0] / a), Math.round(black[1] / a), Math.round(black[2] / a), Math.min(1, a)];
    };
    const over = (top: number[], base: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3]));
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const out: Array<{ kind: 'ui'; what: string; ratio: number; required: number; fg: string; bg: string }> = [];
    for (const p of list) {
      const bg = over(rgb(p.bg), [255, 255, 255]);
      const fg = over(rgb(p.fg), bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      const r = (hi + 0.05) / (lo + 0.05);
      if (r < p.min) out.push({ kind: 'ui', what: p.name, ratio: Math.round(r * 100) / 100, required: p.min, fg: p.fg, bg: p.bg });
    }
    return out;
  }, pairs);
}
