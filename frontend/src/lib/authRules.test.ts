import { describe, expect, it } from 'vitest';
import { strings } from '../i18n';
import { fill } from './format';
import type { PasswordRules, UserNameRules } from '../types';
import {
  RECOVERY_CODE_LENGTH,
  SETUP_CODE_LENGTH,
  TOTP_LENGTH,
  codeCharsRule,
  digitsRule,
  passwordChecks,
  passwordRule,
  repeatRule,
  required,
  stripDashes,
  userNameRule,
} from './authRules';

// The limits come from the server; these are the values of backend/API.md.
const passwordRules: PasswordRules = { minLength: 10, maxLength: 128, requireLetter: true, requireDigit: true, notEqualUserName: true };
const userNameRules: UserNameRules = { minLength: 3, maxLength: 32, pattern: '^[A-Za-z0-9._-]+$', caseInsensitiveUnique: true };

describe.each(['de', 'en'] as const)('account rules (%s)', (lang) => {
  const t = strings[lang];

  describe('passwordChecks', () => {
    const by = (value: string, name = 'anna') => Object.fromEntries(passwordChecks(passwordRules, t, value, name).map((c) => [c.id, c.ok]));

    it('flags every unmet rule at once, with the current length in the text', () => {
      expect(by('abc')).toEqual({ min: false, chars: false, name: true });
      const min = passwordChecks(passwordRules, t, 'abc', 'anna').find((c) => c.id === 'min')!;
      expect(min.text).toContain('10');
      expect(min.text).toContain('3');
    });
    it('needs both a letter and a digit', () => {
      expect(by('abcdefghij').chars).toBe(false);
      expect(by('1234567890').chars).toBe(false);
      expect(by('abcdefghi1').chars).toBe(true);
    });
    it('accepts unicode letters', () => {
      expect(by('Überlänge-12').chars).toBe(true);
    });
    it('refuses the user name, ignoring case', () => {
      expect(by('ANNA123456x', 'anna123456X').name).toBe(false);
      expect(by('some-Passwort-1', 'anna').name).toBe(true);
      expect(by('anything12345', '').name).toBe(true);
    });
    it('adds a maximum check only when the value is too long', () => {
      expect(passwordChecks(passwordRules, t, 'a1'.repeat(10), 'x').some((c) => c.id === 'max')).toBe(false);
      expect(passwordChecks(passwordRules, t, 'a1'.repeat(65), 'x').find((c) => c.id === 'max')!.ok).toBe(false);
    });
    it('reads the limits from the rules, never from constants', () => {
      const strict: PasswordRules = { ...passwordRules, minLength: 14, requireDigit: false };
      const checks = passwordChecks(strict, t, 'abcdefghijklm', 'x');
      expect(checks.find((c) => c.id === 'min')!.ok).toBe(false);
      expect(checks.find((c) => c.id === 'chars')!.ok).toBe(true);
    });
  });

  describe('passwordRule', () => {
    it('returns the first failing check as one message and nothing when fine', () => {
      const rule = passwordRule(passwordRules, t, () => 'anna');
      expect(rule('abc')).toContain('10');
      expect(rule('abcdefghijkl')).toBe(t.account.rules.letterDigit);
      expect(rule('Gutes-Passwort-1')).toBe('');
    });
    it('asks for the user name at check time, not at creation', () => {
      let name = 'xyz';
      const rule = passwordRule(passwordRules, t, () => name);
      expect(rule('Hallo-Welt-123')).toBe('');
      name = 'hallo-welt-123';
      expect(rule('Hallo-Welt-123')).toBe(t.account.rules.notUserName);
    });
  });

  describe('userNameRule', () => {
    const rule = userNameRule(userNameRules, t);
    it('asks for a name when empty', () => expect(rule('')).toBe(t.validation.required));
    it('names the first forbidden character', () => {
      expect(rule('an na')).toBe(fill(t.account.rules.userNameChar, { char: ' ' }));
      expect(rule('anna!')).toBe(fill(t.account.rules.userNameChar, { char: '!' }));
    });
    it('states the length and the limit when too short or too long', () => {
      expect(rule('ab')).toBe(t.account.rules.userNameShort.replace('{n}', '2').replace('{min}', '3'));
      expect(rule('a'.repeat(33))).toBe(t.account.rules.userNameLong.replace('{n}', '33').replace('{max}', '32'));
    });
    it('accepts letters, digits and . _ -', () => {
      for (const v of ['abc', 'Anna.Muster_01-x', 'a'.repeat(32)]) expect(rule(v)).toBe('');
    });
  });

  describe('repeatRule', () => {
    it('flags as soon as the repeat can no longer become the match', () => {
      const rule = repeatRule(t, () => 'Geheim-Passwort-1');
      expect(rule('')).toBe(t.validation.required);
      expect(rule('Geh')).toBe('');
      expect(rule('Geheim-Passwort-1')).toBe('');
      expect(rule('Gex')).toBe(t.account.rules.mismatch);
      expect(rule('Geheim-Passwort-12')).toBe(t.account.rules.mismatch);
    });
    it('re-checks against the current first field', () => {
      let first = 'abc';
      const rule = repeatRule(t, () => first);
      expect(rule('abc')).toBe('');
      first = 'abd';
      expect(rule('abc')).toBe(t.account.rules.mismatch);
    });
  });

  describe('required', () => {
    it('wraps a rule and reports an empty value first', () => {
      const rule = required(t, (v) => (v === 'bad' ? 'nope' : ''));
      expect(rule('')).toBe(t.validation.required);
      expect(rule('  ')).toBe(t.validation.required);
      expect(rule('bad')).toBe('nope');
      expect(rule('good')).toBe('');
    });
    it('works without an inner rule', () => {
      expect(required(t)('x')).toBe('');
    });
  });

  describe('code rules', () => {
    it('digitsRule: only a non-digit is wrong, unfinished is fine', () => {
      const rule = digitsRule(t);
      expect(rule('')).toBe('');
      expect(rule('48')).toBe('');
      expect(rule('48a')).toBe(fill(t.account.rules.codeDigits, { char: 'a' }));
      expect(rule('12 34')).toBe(fill(t.account.rules.codeDigits, { char: ' ' }));
    });
    it('codeCharsRule: letters, digits and dashes', () => {
      const rule = codeCharsRule(t);
      expect(rule('7KQ2-M9XD-H4TB')).toBe('');
      expect(rule('7kq2m9xdh4')).toBe('');
      expect(rule('7KQ2_M9')).toBe(fill(t.account.rules.codeChars, { char: '_' }));
      expect(rule('7KQ2!')).toBe(fill(t.account.rules.codeChars, { char: '!' }));
    });
  });
});

describe('code lengths and dash handling', () => {
  it('match the formats of the server', () => {
    expect(SETUP_CODE_LENGTH).toBe(12); // XXXX-XXXX-XXXX
    expect(RECOVERY_CODE_LENGTH).toBe(10); // XXXXX-XXXXX
    expect(TOTP_LENGTH).toBe(6);
    expect(stripDashes('7KQ2-M9XD-H4TB')).toHaveLength(SETUP_CODE_LENGTH);
    expect(stripDashes('7KQ2M-9XDH4')).toHaveLength(RECOVERY_CODE_LENGTH);
  });
});
