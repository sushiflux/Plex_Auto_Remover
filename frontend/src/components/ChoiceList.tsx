import type { ReactNode } from 'react';

export interface Choice<T extends string> {
  id: T;
  title: string;
  description: string;
  badge?: ReactNode;
}

interface ChoiceListProps<T extends string> {
  choices: Choice<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  'data-hint'?: string;
}

/**
 * One setting with 2 to 3 options that each need a sentence of explanation: a connected vertical list in the
 * segmented-bar style (thin lines, accent line on the left edge of the chosen option). Every explanation stays
 * visible, so choosing never changes the height.
 */
export function ChoiceList<T extends string>({ choices, value, onChange, ariaLabel, ...rest }: ChoiceListProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="seg vert !overflow-hidden" data-hint={rest['data-hint']}>
      {choices.map((c) => {
        const active = c.id === value;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-selected={active}
            className="!h-auto !py-3 !items-start !text-left !whitespace-normal"
            onClick={() => onChange(c.id)}
          >
            <span
              aria-hidden="true"
              className="mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 grid place-items-center"
              style={{ borderColor: active ? 'var(--c-accent-fill)' : 'var(--c-control-border)' }}
            >
              {active && <span className="w-2 h-2 rounded-full" style={{ background: 'var(--c-accent-fill)' }} />}
            </span>
            <span className="block min-w-0">
              <span className="flex items-center gap-2 font-semibold">
                {c.title}
                {c.badge}
              </span>
              <span className="block text-[13px] font-normal muted mt-0.5">{c.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
