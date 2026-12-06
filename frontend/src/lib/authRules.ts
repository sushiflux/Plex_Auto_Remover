import type { Strings } from '../i18n';
import type { PasswordRules, UserNameRules } from '../types';
import { fill } from './format';
import type { Rule } from './rules';

/**
 * Field rules for accounts. The limits come from the server (`passwordRules`, `userNameRules` in every status
 * response); nothing here hardcodes a number, so the server stays the one source.
 */
export interface PasswordCheck {
  id: string;
  ok: boolean;
  text: string;
}

export function passwordChecks(rules: PasswordRules, t: Strings, value: string, userName: string): PasswordCheck[] {
  const a = t.account.rules;
  const checks: PasswordCheck[] = [
    { id: 'min', ok: value.length >= rules.minLength, text: fill(a.minLength, { min: rules.minLength, n: value.length }) },
  ];
  if (value.length > rules.maxLength) {
    checks.push({ id: 'max', ok: false, text: fill(a.maxLength, { max: rules.maxLength, n: value.length }) });
  }
  if (rules.requireLetter || rules.requireDigit) {
    const letter = !rules.requireLetter || /\p{L}/u.test(value);
    const digit = !rules.requireDigit || /\d/.test(value);
    const text = rules.requireLetter && rules.requireDigit ? a.letterDigit : rules.requireLetter ? a.letter : a.digit;
    checks.push({ id: 'chars', ok: letter && digit, text });
  }
  if (rules.notEqualUserName) {
    checks.push({ id: 'name', ok: !userName || value.toLowerCase() !== userName.toLowerCase(), text: a.notUserName });
  }
  return checks;
}

/** First failing password check as a single message ('' when all pass). */
export function passwordRule(rules: PasswordRules, t: Strings, userName: () => string): Rule {
  return (value) => passwordChecks(rules, t, value, userName()).find((c) => !c.ok)?.text ?? '';
}

export function userNameRule(rules: UserNameRules, t: Strings): Rule {
  const re = new RegExp(rules.pattern);
  return (value) => {
    if (value === '') return t.validation.required;
    for (const ch of value) {
      if (!re.test(ch)) return fill(t.account.rules.userNameChar, { char: ch });
    }
    if (value.length < rules.minLength) return fill(t.account.rules.userNameShort, { n: value.length, min: rules.minLength });
    if (value.length > rules.maxLength) return fill(t.account.rules.userNameLong, { n: value.length, max: rules.maxLength });
    if (rules.reserved?.some((r) => r.toLowerCase() === value.toLowerCase())) return fill(t.account.rules.userNameReserved, { name: value });
    return '';
  };
}

/** Repeat field: flagged as soon as it can no longer become the match; recomputed when the first field changes. */
export function repeatRule(t: Strings, first: () => string): Rule {
  return (value) => {
    if (value === '') return t.validation.required;
    const a = first();
    if (!a.startsWith(value) || value.length > a.length) return t.account.rules.mismatch;
    return '';
  };
}

/** Wraps a rule so an empty value reports "required"; the Field only shows it after typing/emptying or a submit attempt. */
export function required(t: Strings, rule?: Rule): Rule {
  return (value) => (value.trim() === '' ? t.validation.required : rule ? rule(value) : '');
}

/** One-time TOTP code: digits only. Fewer than `length` digits is unfinished (calm), a wrong character is red. */
export function digitsRule(t: Strings): Rule {
  return (value) => {
    const bad = value.match(/\D/);
    return bad ? fill(t.account.rules.codeDigits, { char: bad[0] }) : '';
  };
}

/** Recovery code like 7KQ2M-9XDH4 or setup code like 7KQ2-M9XD-H4TB: letters, digits and dashes. */
export function codeCharsRule(t: Strings): Rule {
  return (value) => {
    const bad = value.match(/[^A-Za-z0-9-]/);
    return bad ? fill(t.account.rules.codeChars, { char: bad[0] }) : '';
  };
}

export const SETUP_CODE_LENGTH = 12; // XXXX-XXXX-XXXX without dashes
export const RECOVERY_CODE_LENGTH = 10; // XXXXX-XXXXX without dash
export const TOTP_LENGTH = 6;

export const stripDashes = (v: string) => v.replace(/-/g, '');
