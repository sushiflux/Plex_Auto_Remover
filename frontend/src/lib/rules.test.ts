import { describe, expect, it } from 'vitest';
import { strings } from '../i18n';
import { LIMITS, isCompletePin, makeRules, mappingRowErrors } from './rules';

const langs = ['de', 'en'] as const;

describe.each(langs)('field rules (%s)', (lang) => {
  const t = strings[lang];
  const rules = makeRules(t);

  describe('integerRange', () => {
    const rule = rules.integerRange(1, 3650);
    it('accepts the limits and values between', () => {
      for (const v of ['1', '180', '3650', ' 42 ']) expect(rule(v)).toBe('');
    });
    it('asks for a value when empty', () => {
      expect(rule('')).toBe(t.validation.required);
      expect(rule('   ')).toBe(t.validation.required);
    });
    it('names the offending text when it is not a whole number', () => {
      for (const v of ['abc', '1.5', '1e3', '12a']) expect(rule(v)).toContain(v.trim());
    });
    it('states the range and the current value when outside', () => {
      const message = rule('5000');
      expect(message).toContain('5000');
      expect(message).toContain('3650');
      expect(rule('0')).toContain('0');
      expect(rule('-3')).not.toBe('');
    });
  });

  describe('plexUrl', () => {
    it('treats an empty URL as not configured yet', () => {
      expect(rules.plexUrl('')).toBe('');
    });
    it('accepts http and https with host and port', () => {
      for (const v of ['http://192.168.1.10:32400', 'https://plex.example.com', 'http://tower:32400/']) expect(rules.plexUrl(v)).toBe('');
    });
    it('refuses other schemes and unparsable text', () => {
      for (const v of ['ftp://host', 'tower:32400', 'plex', 'javascript:alert(1)']) expect(rules.plexUrl(v)).toBe(t.validation.urlScheme);
    });
    it('refuses credentials, query and fragment', () => {
      expect(rules.plexUrl('http://user:pw@host')).toBe(t.validation.urlCredentials);
      expect(rules.plexUrl('http://host/?a=1')).toBe(t.validation.urlQuery);
      expect(rules.plexUrl('http://host/#x')).toBe(t.validation.urlQuery);
    });
  });

  describe('plexToken', () => {
    it('accepts up to the limit and states length and limit beyond it', () => {
      expect(rules.plexToken('x'.repeat(LIMITS.plexTokenMax))).toBe('');
      const message = rules.plexToken('x'.repeat(LIMITS.plexTokenMax + 1));
      expect(message).toContain(String(LIMITS.plexTokenMax + 1));
      expect(message).toContain(String(LIMITS.plexTokenMax));
    });
  });

  describe('publicUrl', () => {
    it('accepts empty and http(s) addresses', () => {
      for (const v of ['', 'http://tower.local:8080', 'https://par.example.com/']) expect(rules.publicUrl(v)).toBe('');
    });
    it('refuses other schemes and credentials', () => {
      for (const v of ['tower', 'ftp://x', 'http://a:b@host']) expect(rules.publicUrl(v)).toBe(t.validation.publicUrl);
    });
  });

  describe('webhook', () => {
    const good = 'https://discord.com/api/webhooks/1/abc';
    it('accepts an https Discord webhook address, empty means none', () => {
      expect(rules.webhook(good)).toBe('');
      expect(rules.webhook('')).toBe('');
      expect(rules.webhook('https://discordapp.com/api/webhooks/1/abc')).toBe('');
    });
    it('refuses http, other hosts, ports and other paths', () => {
      expect(rules.webhook('http://discord.com/api/webhooks/1/a')).toBe(t.validation.webhookScheme);
      expect(rules.webhook('nonsense')).toBe(t.validation.webhookScheme);
      expect(rules.webhook('https://discord.com:8443/api/webhooks/1/a')).toBe(t.validation.webhookPort);
      expect(rules.webhook('https://example.com/api/webhooks/1/a')).toContain('example.com');
      expect(rules.webhook('https://discord.com/other')).toBe(t.validation.webhookPath);
      expect(rules.webhook('https://u:p@discord.com/api/webhooks/1/a')).toBe(t.validation.urlCredentials);
    });
  });

  describe('absolutePath', () => {
    it('accepts unix and drive paths, empty is left to the row check', () => {
      for (const v of ['/media/movies', 'C:/media', 'C:\\media', 'D:', '']) expect(rules.absolutePath()(v)).toBe('');
    });
    it('refuses relative paths', () => {
      for (const v of ['movies', './movies', 'media/movies']) expect(rules.absolutePath()(v)).toBe(t.validation.pathAbsolute);
    });
    it('refuses the root only where asked', () => {
      expect(rules.absolutePath()('/')).toBe('');
      expect(rules.absolutePath({ rejectRoot: true })('/')).toBe(t.validation.pathRoot);
      expect(rules.absolutePath({ rejectRoot: true })('C:\\')).toBe(t.validation.pathRoot);
      expect(rules.absolutePath({ rejectRoot: true })('/media')).toBe('');
    });
    it('refuses paths beyond the length limit', () => {
      expect(rules.absolutePath()('/' + 'a'.repeat(LIMITS.mappingPathMax))).toContain(String(LIMITS.mappingPathMax));
    });
  });

  describe('pin', () => {
    it('is calm while unfinished and red for a wrong character or too many digits', () => {
      expect(rules.pin('')).toBe('');
      expect(rules.pin('12')).toBe('');
      expect(rules.pin('1234')).toBe('');
      expect(rules.pin('12a')).toContain('a');
      expect(rules.pin('12345')).toBe(t.validation.pinTooLong);
    });
  });

  describe('mappingRowErrors', () => {
    it('ignores completely empty rows', () => {
      expect(mappingRowErrors({ plexPrefix: '', localPrefix: '' }, rules, t)).toEqual({ plex: '', local: '' });
    });
    it('asks for the missing side and checks the other', () => {
      expect(mappingRowErrors({ plexPrefix: '/data', localPrefix: '' }, rules, t)).toEqual({ plex: '', local: t.validation.pathMissingLocal });
      expect(mappingRowErrors({ plexPrefix: '', localPrefix: '/media' }, rules, t)).toEqual({ plex: t.validation.pathMissingPlex, local: '' });
      expect(mappingRowErrors({ plexPrefix: 'data', localPrefix: '/' }, rules, t)).toEqual({ plex: t.validation.pathAbsolute, local: t.validation.pathRoot });
    });
  });
});

describe('isCompletePin', () => {
  it('is true for exactly four digits only', () => {
    expect(isCompletePin('1234')).toBe(true);
    for (const v of ['', '123', '12345', '12a4', '１２３４']) expect(isCompletePin(v)).toBe(false);
  });
});

describe('German and English share one shape', () => {
  it('has the same validation keys', () => {
    expect(Object.keys(strings.en.validation).sort()).toEqual(Object.keys(strings.de.validation).sort());
  });
});
