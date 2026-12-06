import type { ReactNode } from 'react';

interface SettingsCardProps {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Right side of the card heading (an action of this card). */
  headAction?: ReactNode;
}

/** A titled block on an administration tab. */
export function SettingsCard({ title, description, children, className, headAction }: SettingsCardProps) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || headAction) && (
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div className="min-w-0 flex-1 basis-[240px]">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="muted text-[13px] mt-0.5">{description}</p>}
          </div>
          {headAction}
        </div>
      )}
      {children}
    </section>
  );
}
