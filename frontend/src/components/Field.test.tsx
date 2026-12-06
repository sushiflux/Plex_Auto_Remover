import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Field, SubmitAttemptContext } from './Field';
import { PrefsProvider } from '../hooks/usePrefs';
import { strings } from '../i18n';
import type { Rule } from '../lib/rules';

const t = strings.de;

/** Controlled host, like every form in the app. */
function Host({ rule, serverError, submitted = false, help, initial = '' }: { rule?: Rule; serverError?: string; submitted?: boolean; help?: string; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <PrefsProvider>
      <SubmitAttemptContext.Provider value={submitted}>
        <Field label="Code" value={value} onChange={setValue} rule={rule} serverError={serverError} help={help} />
      </SubmitAttemptContext.Provider>
    </PrefsProvider>
  );
}

const digits: Rule = (v) => (/\D/.test(v) ? `Nicht erlaubt: „${v.match(/\D/)![0]}“` : '');
const required: Rule = (v) => (v === '' ? 'Pflichtfeld' : digits(v));

const input = () => screen.getByLabelText('Code') as HTMLInputElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const slot = () => document.getElementById(input().getAttribute('aria-describedby')!)!;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('par-lang', 'de');
  window.history.replaceState({}, '', '/');
});
afterEach(cleanup);

describe('Field', () => {
  it('stays calm while untouched and empty, even when the rule would complain', () => {
    render(<Host rule={required} />);
    expect(input().getAttribute('aria-invalid')).toBe('false');
    expect(slot().textContent).toBe('');
  });

  it('shows the message on every keystroke, with aria-invalid and the text', () => {
    render(<Host rule={digits} />);
    type('4');
    expect(input().getAttribute('aria-invalid')).toBe('false');
    type('4a');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(slot().textContent).toContain('Nicht erlaubt: „a“');
    expect(slot().className).toContain('err');
  });

  it('clears the message the moment the value is fine', () => {
    render(<Host rule={digits} />);
    type('4a');
    type('44');
    expect(input().getAttribute('aria-invalid')).toBe('false');
    expect(slot().textContent).toBe('');
  });

  it('shows "required" after typing and emptying again', () => {
    render(<Host rule={required} />);
    type('1');
    type('');
    expect(slot().textContent).toBe('Pflichtfeld');
    expect(input().getAttribute('aria-invalid')).toBe('true');
  });

  it('marks an untouched empty field after a send attempt', () => {
    render(<Host rule={required} submitted />);
    expect(slot().textContent).toBe('Pflichtfeld');
    expect(input().getAttribute('aria-invalid')).toBe('true');
  });

  it('shows the server answer instead of the rule message and keeps it until the parent clears it', () => {
    const { rerender } = render(<Host rule={digits} serverError="Der Code stimmt nicht" />);
    expect(slot().textContent).toBe('Der Code stimmt nicht');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    rerender(<Host rule={digits} />);
    expect(slot().textContent).toBe('');
  });

  it('shows calm help text in the same slot when there is no problem', () => {
    render(<Host rule={digits} help="6 von 12 Zeichen eingegeben" />);
    expect(slot().textContent).toBe('6 von 12 Zeichen eingegeben');
    expect(slot().className).not.toContain('err');
    type('x');
    expect(slot().textContent).toContain('Nicht erlaubt');
  });

  it('always renders the message slot, so the room is reserved', () => {
    render(<Host rule={digits} />);
    expect(slot()).not.toBeNull();
    expect(slot().getAttribute('aria-live')).toBe('polite');
  });

  it('links the input to its label and to the message slot', () => {
    render(<Host rule={digits} />);
    expect(screen.getByText('Code').tagName).toBe('LABEL');
    expect(input().getAttribute('aria-describedby')).toBe(slot().id);
  });

  it('reveals and hides a password with a named toggle', () => {
    function Pw() {
      const [v, setV] = useState('geheim');
      return (
        <PrefsProvider>
          <Field label="Passwort" type="password" revealable value={v} onChange={setV} />
        </PrefsProvider>
      );
    }
    render(<Pw />);
    const field = screen.getByLabelText('Passwort', { selector: 'input' }) as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: t.common.showPassword }));
    expect(field.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: t.common.hidePassword }));
    expect(field.type).toBe('password');
  });

  it('sends Enter to the caller without submitting a form', () => {
    let entered = 0;
    render(
      <PrefsProvider>
        <Field label="Code" value="" onChange={() => undefined} onEnter={() => (entered += 1)} />
      </PrefsProvider>,
    );
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(entered).toBe(1);
  });
});
