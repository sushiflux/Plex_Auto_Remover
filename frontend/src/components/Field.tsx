import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useLang } from '../hooks/usePrefs';
import type { Rule } from '../lib/rules';

/** True after the user pressed save with problems: every invalid field then shows its message, even untouched empty ones. */
export const SubmitAttemptContext = createContext(false);

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Live rule: returns the message for the current value or ''. Runs on every keystroke. */
  rule?: Rule;
  /** Answer the server gave about this field; the parent clears it as soon as the field is edited. */
  serverError?: string;
  /** Calm help text; shares the reserved two-line slot with the error message. */
  help?: ReactNode;
  type?: 'text' | 'url' | 'password' | 'number';
  placeholder?: string;
  mono?: boolean;
  inputMode?: 'text' | 'numeric' | 'url';
  maxLength?: number;
  disabled?: boolean;
  autoComplete?: string;
  className?: string;
  /** Shown to the right of the input (e.g. a button). */
  after?: ReactNode;
  'data-hint'?: string;
  'data-field'?: string;
  id?: string;
  /** Visually hide the label but keep it for screen readers (tables, dense rows). */
  hideLabel?: boolean;
  letterSpacing?: boolean;
  /** Password field with a show/hide button inside the input. */
  revealable?: boolean;
  /** Show the rule message in the reserved slot below (default). Off when the caller renders its own rule list. */
  inlineMessage?: boolean;
  onEnter?: () => void;
  /** Large centred monospace style for one-time codes. */
  codeStyle?: boolean;
  autoFocus?: boolean;
}

/**
 * The one text field. Shows its rule message on every keystroke (aria-invalid plus text, never colour
 * alone), stays calm while untouched and empty, and always reserves the message slot so nothing moves.
 */
export function Field({
  label,
  value,
  onChange,
  rule,
  serverError,
  help,
  type = 'text',
  placeholder,
  mono,
  inputMode,
  maxLength,
  disabled,
  autoComplete = 'off',
  className,
  after,
  hideLabel,
  letterSpacing,
  revealable,
  inlineMessage = true,
  onEnter,
  codeStyle,
  autoFocus,
  ...rest
}: FieldProps) {
  const { t } = useLang();
  const [shown, setShown] = useState(false);
  const autoId = useId();
  const id = rest.id ?? autoId;
  const submitted = useContext(SubmitAttemptContext);
  const [touched, setTouched] = useState(false);

  const ruleMessage = rule ? rule(value) : '';
  const visible = ruleMessage !== '' && (value !== '' || touched || submitted);
  const message = serverError || (visible ? ruleMessage : '');
  const invalid = message !== '';

  return (
    <div className={className} data-hint={rest['data-hint']} data-field={rest['data-field']} data-invalid={invalid || undefined}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'field-label'}>
        {label}
      </label>
      <div className="flex items-start gap-2">
        <div className="relative flex-1 min-w-0">
          <input
            id={id}
            className={`input ${mono || codeStyle ? 'mono' : ''} ${revealable ? '!pr-12' : ''}`}
            style={{
              ...(letterSpacing ? { letterSpacing: '0.35em' } : {}),
              ...(codeStyle ? { textAlign: 'center', fontSize: 22, letterSpacing: '0.4em', height: 52 } : {}),
            }}
            type={revealable && shown ? 'text' : type}
            value={value}
            placeholder={placeholder}
            inputMode={inputMode}
            maxLength={maxLength}
            disabled={disabled}
            autoComplete={autoComplete}
            autoFocus={autoFocus}
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={`${id}-hint`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && onEnter) {
                e.preventDefault();
                onEnter();
              }
            }}
            onChange={(e) => {
              setTouched(true);
              onChange(e.target.value);
            }}
          />
          {revealable && (
            <button
              type="button"
              className="icon-btn sm absolute right-0 top-0"
              style={{ height: 44 }}
              aria-label={shown ? t.common.hidePassword : t.common.showPassword}
              aria-pressed={shown}
              onClick={() => setShown((v) => !v)}
            >
              {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}
        </div>
        {after}
      </div>
      {inlineMessage && (
        <div id={`${id}-hint`} className={`hint ${invalid ? 'err' : ''}`} aria-live="polite">
          {invalid ? (
            <>
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{message}</span>
            </>
          ) : (
            help
          )}
        </div>
      )}
    </div>
  );
}
