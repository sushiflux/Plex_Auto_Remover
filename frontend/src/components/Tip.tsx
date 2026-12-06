import { cloneElement, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';

interface TipProps {
  label: string;
  side?: 'top' | 'right' | 'bottom';
  children: ReactElement<Record<string, unknown>>;
  /** When false the child is returned untouched (e.g. the sidebar is expanded and shows text anyway). */
  enabled?: boolean;
  /** Use the tip text as the accessible name (icon-only controls). Off for buttons that have their own text. */
  asName?: boolean;
}

/**
 * Own tooltip (no browser `title`). Shows on hover and keyboard focus, positioned in a portal so a
 * scrolling container can never clip it.
 */
export function Tip({ label, side = 'top', children, enabled = true, asName = true }: TipProps) {
  const [pos, setPos] = useState<{ x: number; y: number; tx: string } | null>(null);
  const ref = useRef<HTMLElement | null>(null);
  // Same fragment shape as the enabled branch, so toggling `enabled` never remounts the child.
  if (!enabled) return <>{children}{null}</>;

  const show = (el: HTMLElement) => {
    ref.current = el;
    const r = el.getBoundingClientRect();
    if (side === 'right') setPos({ x: r.right + 8, y: r.top + r.height / 2, tx: 'translateY(-50%)' });
    else if (side === 'bottom') setPos({ x: r.left + r.width / 2, y: r.bottom + 8, tx: 'translateX(-50%)' });
    else setPos({ x: r.left + r.width / 2, y: r.top - 8, tx: 'translate(-50%, -100%)' });
  };
  const hide = () => setPos(null);

  const props = children.props as {
    onMouseEnter?: (e: React.MouseEvent<HTMLElement>) => void;
    onMouseLeave?: (e: React.MouseEvent<HTMLElement>) => void;
    onFocus?: (e: React.FocusEvent<HTMLElement>) => void;
    onBlur?: (e: React.FocusEvent<HTMLElement>) => void;
    'aria-label'?: string;
  };

  const child = cloneElement(children, {
    ...(asName ? { 'aria-label': props['aria-label'] ?? label } : {}),
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      props.onMouseEnter?.(e);
      show(e.currentTarget);
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      props.onMouseLeave?.(e);
      hide();
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      props.onFocus?.(e);
      if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      props.onBlur?.(e);
      hide();
    },
  });

  return (
    <>
      {child}
      {pos &&
        createPortal(
          <div role="tooltip" className="tip" style={{ left: pos.x, top: pos.y, transform: pos.tx }}>
            {label}
          </div>,
          document.body,
        )}
    </>
  );
}
