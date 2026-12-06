import type { Strings } from '../i18n';
import type { PathMappingRule } from '../types';
import { fill } from './format';

/**
 * The one module with every field rule. Each rule returns a message that states the rule and the current
 * state, or '' when the value is fine. The limits mirror the server (backend/Endpoints/SettingsEndpoints.cs,
 * Services/PathMappingService.cs, Services/DiscordWebhookService.cs); the client is never stricter, the
 * server checks everything again.
 */
export const LIMITS = {
  inactivityDays: { min: 1, max: 3650 },
  scanIntervalDays: { min: 1, max: 365 },
  plexTokenMax: 200,
  publicUrlMax: 500,
  webhookMax: 500,
  mappingMax: 50,
  mappingPathMax: 1000,
  pinLength: 4,
} as const;

export type Rule = (value: string) => string;

export interface Rules {
  integerRange: (min: number, max: number) => Rule;
  plexUrl: Rule;
  plexToken: Rule;
  publicUrl: Rule;
  webhook: Rule;
  absolutePath: (opts?: { rejectRoot?: boolean }) => Rule;
  pin: Rule;
}

/** Normalises like the server: backslashes to slashes, then "/x" or "C:/x" is absolute. */
function isAbsolutePath(path: string): boolean {
  const p = path.trim().replace(/\\/g, '/');
  if (p.startsWith('/')) return true;
  return /^[A-Za-z]:(\/|$)/.test(p);
}

function isRootPath(path: string): boolean {
  const p = path.trim().replace(/\\/g, '/');
  // "/" and "C:/" are roots; "/a/.." climbing back to the root is rare enough to leave to the server
  return /^\/+$/.test(p) || /^[A-Za-z]:\/*$/.test(p);
}

export function makeRules(t: Strings): Rules {
  const v = t.validation;
  return {
    integerRange: (min, max) => (value) => {
      const s = value.trim();
      if (s === '') return v.required;
      if (!/^-?\d+$/.test(s)) return fill(v.notInteger, { value: s });
      const n = Number(s);
      if (n < min || n > max) return fill(v.outOfRange, { value: n, min, max });
      return '';
    },
    plexUrl: (value) => {
      const s = value.trim();
      if (s === '') return ''; // an empty URL means "not configured yet"
      let url: URL;
      try {
        url = new URL(s);
      } catch {
        return v.urlScheme;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return v.urlScheme;
      if (!url.hostname) return v.urlHost;
      if (url.username || url.password) return v.urlCredentials;
      if (url.search || url.hash) return v.urlQuery;
      return '';
    },
    plexToken: (value) =>
      value.length > LIMITS.plexTokenMax ? fill(v.tooLong, { n: value.length, max: LIMITS.plexTokenMax }) : '',
    publicUrl: (value) => {
      const s = value.trim();
      if (s === '') return '';
      if (s.length > LIMITS.publicUrlMax) return fill(v.tooLong, { n: s.length, max: LIMITS.publicUrlMax });
      try {
        const url = new URL(s);
        if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname && !url.username && !url.password)
          return '';
      } catch {
        // fall through
      }
      return v.publicUrl;
    },
    webhook: (value) => {
      const s = value.trim();
      if (s === '') return '';
      if (s.length > LIMITS.webhookMax) return fill(v.tooLong, { n: s.length, max: LIMITS.webhookMax });
      let url: URL;
      try {
        url = new URL(s);
      } catch {
        return v.webhookScheme;
      }
      if (url.protocol !== 'https:') return v.webhookScheme;
      if (url.username || url.password) return v.urlCredentials;
      if (url.port) return v.webhookPort;
      const host = url.hostname.toLowerCase();
      if (host !== 'discord.com' && host !== 'discordapp.com') return fill(v.webhookHost, { host });
      if (!url.pathname.toLowerCase().startsWith('/api/webhooks/')) return v.webhookPath;
      return '';
    },
    absolutePath:
      (opts = {}) =>
      (value) => {
        const s = value.trim();
        if (s === '') return '';
        if (s.length > LIMITS.mappingPathMax) return fill(v.tooLong, { n: s.length, max: LIMITS.mappingPathMax });
        if (!isAbsolutePath(s)) return v.pathAbsolute;
        if (opts.rejectRoot && isRootPath(s)) return v.pathRoot;
        return '';
      },
    pin: (value) => {
      if (value === '') return '';
      const bad = value.match(/\D/);
      if (bad) return fill(v.pinDigits, { char: bad[0] });
      if (value.length > LIMITS.pinLength) return v.pinTooLong;
      return ''; // fewer than 4 digits is unfinished, not wrong: shown calm, just not sent
    },
  };
}

/** A PIN is only sent when it is exactly four digits. */
export function isCompletePin(value: string): boolean {
  return new RegExp(`^\\d{${LIMITS.pinLength}}$`).test(value);
}

/** Row-level checks for one path mapping; returns messages per side (empty rows are ignored by the server). */
export function mappingRowErrors(rule: PathMappingRule, rules: Rules, t: Strings): { plex: string; local: string } {
  const plexEmpty = rule.plexPrefix.trim() === '';
  const localEmpty = rule.localPrefix.trim() === '';
  if (plexEmpty && localEmpty) return { plex: '', local: '' };
  const abs = rules.absolutePath();
  const absLocal = rules.absolutePath({ rejectRoot: true });
  return {
    plex: plexEmpty ? t.validation.pathMissingPlex : abs(rule.plexPrefix),
    local: localEmpty ? t.validation.pathMissingLocal : absLocal(rule.localPrefix),
  };
}
