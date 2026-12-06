import type { ReactNode } from 'react';
import { Toggle } from './Toggle';

interface ToggleRowProps {
  title: string;
  description?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  'data-hint'?: string;
}

/** A settings line: title and one-sentence explanation on the left, the switch on the right. */
export function ToggleRow({ title, description, checked, onChange, disabled, ...rest }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 border-b border-[var(--c-border)] last:border-b-0" data-hint={rest['data-hint']}>
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {description && <p className="muted text-[13px] mt-0.5">{description}</p>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} disabled={disabled} />
    </div>
  );
}
