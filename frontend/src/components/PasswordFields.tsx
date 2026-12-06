import { useContext } from 'react';
import { AlertCircle, Check, ChevronRight, X } from 'lucide-react';
import { Field, SubmitAttemptContext } from './Field';
import { useLang } from '../hooks/usePrefs';
import { passwordChecks, passwordRule, repeatRule, required } from '../lib/authRules';
import type { PasswordRules } from '../types';

interface PasswordFieldsProps {
  rules: PasswordRules;
  /** User name the password must differ from ('' when unknown). */
  userName: string;
  /** Ask for the current password first (own password change). */
  current?: { value: string; onChange: (v: string) => void; serverError?: string };
  newLabel: string;
  repeatLabel: string;
  value: string;
  onChange: (v: string) => void;
  repeat: string;
  onRepeat: (v: string) => void;
  /** Server answer about the new password; cleared by the parent when the field is edited. */
  serverError?: string;
  currentLabel?: string;
  onEnter?: () => void;
  'data-hint'?: string;
  idPrefix?: string;
}

/**
 * Password block: optional current password, new password with a live rule list built from the server's
 * `passwordRules`, and the repeat field (flagged as soon as it can no longer match, re-checked when the first changes).
 * The rule list and the server line have fixed room, so nothing moves while typing.
 */
export function PasswordFields({ rules, userName, current, newLabel, repeatLabel, value, onChange, repeat, onRepeat, serverError, currentLabel, onEnter, idPrefix, ...rest }: PasswordFieldsProps) {
  const { t } = useLang();
  const submitted = useContext(SubmitAttemptContext);
  const started = value !== '' || submitted;
  const checks = passwordChecks(rules, t, value, userName);
  const failing = serverError ? true : false;

  return (
    <div data-hint={rest['data-hint']}>
      {current && (
        <Field
          id={idPrefix ? `${idPrefix}-current` : undefined}
          label={currentLabel ?? t.account.currentPassword}
          type="password"
          revealable
          autoComplete="current-password"
          value={current.value}
          onChange={current.onChange}
          rule={required(t)}
          serverError={current.serverError}
          onEnter={onEnter}
        />
      )}
      <Field
        id={idPrefix ? `${idPrefix}-new` : undefined}
        label={newLabel}
        type="password"
        revealable
        autoComplete="new-password"
        value={value}
        onChange={onChange}
        rule={required(t, passwordRule(rules, t, () => userName))}
        serverError={serverError}
        inlineMessage={false}
        onEnter={onEnter}
      />
      <ul className="rules" style={{ minHeight: 100 }} aria-live="polite">
        {checks.map((c) => (
          <li key={c.id} className={!started ? '' : c.ok ? 'ok' : 'bad'}>
            {!started ? <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" /> : c.ok ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <X className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>{c.text}</span>
          </li>
        ))}
        {failing && (
          <li className="bad">
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{serverError}</span>
          </li>
        )}
      </ul>
      <Field
        id={idPrefix ? `${idPrefix}-repeat` : undefined}
        label={repeatLabel}
        type="password"
        revealable
        autoComplete="new-password"
        value={repeat}
        onChange={onRepeat}
        rule={repeatRule(t, () => value)}
        help={repeat !== '' && repeat === value ? <span style={{ color: 'var(--c-success)' }}>{t.account.rules.matches}</span> : undefined}
        onEnter={onEnter}
      />
    </div>
  );
}

/** True when the pair passes the server's rules (used to decide whether a form may be sent). */
export function passwordPairValid(rules: PasswordRules, t: ReturnType<typeof useLang>['t'], userName: string, value: string, repeat: string): boolean {
  return value !== '' && value === repeat && passwordChecks(rules, t, value, userName).every((c) => c.ok);
}
