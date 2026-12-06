import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** UI rule: no confirmation, alert or input box may come from the browser. Every dialog is the app's own. */
const SRC = path.dirname(fileURLToPath(import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/**
 * Native calls: window./globalThis. forms, bare alert/prompt, and a bare confirm with a text argument.
 * A local function named confirm (the app's own useConfirm, called with an options object or none) is fine.
 */
const FORBIDDEN: Array<[string, RegExp]> = [
  ['window/globalThis confirm, alert or prompt', /\b(?:window|globalThis|self)\s*\.\s*(?:confirm|alert|prompt)\s*\(/],
  ['bare alert( or prompt(', /(?<![.\w$])(?:alert|prompt)\s*\(/],
  ['bare confirm( with a text argument', /(?<![.\w$])confirm\s*\(\s*["'`]/],
];

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('no native browser dialogs in the UI source', () => {
  const files = sources(SRC);

  it('finds the source files it is meant to scan', () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it.each(FORBIDDEN)('contains no %s', (_name, pattern) => {
    const hits = files.flatMap((file) =>
      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .map((line, i) => ({ file: path.relative(SRC, file), line: i + 1, text: line.trim() }))
        .filter((l) => pattern.test(l.text)),
    );
    expect(hits).toEqual([]);
  });

  it('the pattern really catches the forbidden calls', () => {
    for (const bad of ['if (window.confirm("x")) go();', 'alert("x")', 'const v = prompt("x")', 'confirm("sure?")', 'globalThis.alert(1)']) {
      expect(FORBIDDEN.some(([, re]) => re.test(bad)), bad).toBe(true);
    }
    for (const fine of ['await confirm({ title: "x" })', 'const { confirm } = useApp();', 'onConfirm(x)', 'dialog.prompt', 'showAlert(x)']) {
      expect(FORBIDDEN.some(([, re]) => re.test(fine)), fine).toBe(false);
    }
  });
});
