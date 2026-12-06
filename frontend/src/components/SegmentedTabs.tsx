import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export interface SegmentItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  count?: number;
  disabled?: boolean;
}

interface SegmentedTabsProps<T extends string> {
  items: SegmentItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  /** 'tabs' switches between views; 'choice' selects one option of a setting. */
  mode?: 'tabs' | 'choice';
  /** Icon-only items (their label becomes the accessible name). */
  iconsOnly?: boolean;
  className?: string;
  'data-hint'?: string;
}

/**
 * The shared segmented bar: one connected thin bar in one row, the accent line on the bottom edge of the
 * active segment. When the options do not fit the width it becomes a connected vertical list in the same
 * style, never cut or scrolled sideways.
 */
export function SegmentedTabs<T extends string>({ items, value, onChange, ariaLabel, mode = 'tabs', iconsOnly, className, ...rest }: SegmentedTabsProps<T>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [vertical, setVertical] = useState(false);

  useLayoutEffect(() => {
    const check = () => {
      const wrap = wrapRef.current;
      const twin = measureRef.current;
      if (!wrap || !twin) return;
      setVertical(twin.offsetWidth > wrap.clientWidth + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [items.map((i) => `${i.label}${i.count ?? ''}`).join('|')]);

  const buttons = (inTwin: boolean) =>
    items.map((item) => {
      const active = item.id === value;
      const common = {
        type: 'button' as const,
        disabled: item.disabled,
        onClick: () => onChange(item.id),
        tabIndex: inTwin ? -1 : undefined,
      };
      const content = (
        <>
          {item.icon}
          {!iconsOnly && item.label}
          {item.count !== undefined && <span className="seg-cnt">{item.count}</span>}
        </>
      );
      return mode === 'tabs' ? (
        <button key={item.id} {...common} role="tab" aria-selected={active} aria-label={iconsOnly ? item.label : undefined}>
          {content}
        </button>
      ) : (
        <button key={item.id} {...common} aria-pressed={active} aria-label={iconsOnly ? item.label : undefined}>
          {content}
        </button>
      );
    });

  return (
    <div ref={wrapRef} className={`relative ${vertical ? 'w-full' : ''} ${className ?? ''}`} data-hint={rest['data-hint']}>
      <div
        role={mode === 'tabs' ? 'tablist' : 'group'}
        aria-label={ariaLabel}
        className={`seg ${vertical ? 'vert' : ''} ${iconsOnly ? 'icons' : ''}`}
      >
        {buttons(false)}
      </div>
      {/* Invisible twin that always lays the segments out in one row, to know whether they fit. Clipped, so it adds no scroll width. */}
      <div aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: 0, overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none' }}>
        <div ref={measureRef} className={`seg ${iconsOnly ? 'icons' : ''}`} style={{ width: 'max-content', maxWidth: 'none' }}>
          {buttons(true)}
        </div>
      </div>
    </div>
  );
}
