import type { ComponentProps, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'outline' | 'danger' | 'danger-fill' | 'text' | 'text-neutral' | 'text-danger';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  outline: 'btn-outline',
  danger: 'btn-danger',
  'danger-fill': 'btn-danger-fill',
  text: 'btn-text',
  'text-neutral': 'btn-text neutral',
  'text-danger': 'btn-text danger',
};

interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: ReactNode;
  /** While loading the spinner sits over the invisible label, so the button never changes size. */
  loading?: boolean;
}

/** The one button. Every recurring action uses the same variant class everywhere. */
export function Button({ variant = 'outline', size = 'md', icon, loading, className, children, disabled, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={`btn ${VARIANT[variant]} ${size === 'sm' ? 'sm' : ''} ${loading ? 'is-loading' : ''} ${className ?? ''}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <span className="lbl inline-flex items-center gap-2">
        {icon}
        {children}
      </span>
      {loading && (
        <span className="spin-over" aria-hidden="true">
          <Loader2 className="w-4 h-4 animate-spin-slow" />
        </span>
      )}
    </button>
  );
}
