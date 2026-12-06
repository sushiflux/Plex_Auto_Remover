import { ApiError } from '../api/client';
import { tr } from '../i18n';
import { versionLabel } from './buildInfo';

/** Everything the error notice shows and copies. */
export interface ErrorReport {
  headline: string;
  code: string;
  message: string;
  errorId?: string;
  details?: string;
  status?: number;
  at: string;
  version: string;
}

export function toErrorReport(headline: string, err: unknown): ErrorReport {
  const base = { headline, at: new Date().toISOString(), version: versionLabel() };
  if (err instanceof ApiError) {
    // When the shown text is a translation, keep the server's original in the details so nothing is lost.
    const original = err.displayMessage !== err.message ? `Server: ${err.message}` : '';
    return {
      ...base,
      code: err.code,
      message: err.displayMessage,
      errorId: err.errorId,
      details: [original, err.details].filter(Boolean).join('\n') || undefined,
      status: err.status || undefined,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { ...base, code: 'client_error', message: message || tr().errors.unknown, details: err instanceof Error ? err.stack : undefined };
}

/** The complete text for the clipboard: headline, code, message, error id, details, version, time. */
export function reportText(r: ErrorReport): string {
  const e = tr().errors;
  const lines = [`${r.headline} (${r.code})`, `${e.message}: ${r.message}`];
  if (r.errorId) lines.push(`${e.errorId}: ${r.errorId}`);
  if (r.status) lines.push(`HTTP: ${r.status}`);
  if (r.details) lines.push(`${e.details}:\n${r.details}`);
  lines.push(`${e.version}: ${r.version}`, `${e.time}: ${r.at}`);
  return lines.join('\n');
}

/** Clipboard write that also works on plain-http LAN addresses, where navigator.clipboard is unavailable. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back below
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(area);
  const active = document.activeElement as HTMLElement | null;
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  active?.focus?.();
  return ok;
}
