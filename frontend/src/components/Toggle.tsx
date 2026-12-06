import { useLang } from '../hooks/usePrefs';

interface ToggleProps {
  checked: boolean;
  onChange: (value: boolean) => void;
  /** Accessible name; required because the switch itself has no text. */
  label: string;
  disabled?: boolean;
  /** Show the "An"/"Aus" word next to the switch (colour and word, never colour alone). */
  showState?: boolean;
  onText?: string;
  offText?: string;
  id?: string;
}

/** The one on/off switch: red when off, green when on (tokens --c-toggle-off / --c-toggle-on). */
export function Toggle({ checked, onChange, label, disabled, showState = true, onText, offText, id }: ToggleProps) {
  const { lang } = useLang();
  const on = onText ?? (lang === 'de' ? 'An' : 'On');
  const off = offText ?? (lang === 'de' ? 'Aus' : 'Off');
  return (
    <span className="tgl">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className="toggle"
        onClick={() => onChange(!checked)}
      />
      {showState && (
        <span className={`toggle-lbl ${checked ? 'on' : 'off'}`} aria-hidden="true">
          {checked ? on : off}
        </span>
      )}
    </span>
  );
}
