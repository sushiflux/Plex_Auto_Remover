import type { ReactNode, Ref } from 'react';
import { OverlayScrollbarsComponent, type OverlayScrollbarsComponentRef } from 'overlayscrollbars-react';
import type { PartialOptions } from 'overlayscrollbars';

const OPTIONS: PartialOptions = {
  scrollbars: {
    theme: 'os-theme-par',
    // Visible while scrolling and while the pointer is over the thumb; fades out otherwise.
    autoHide: 'scroll',
    autoHideDelay: 800,
    dragScroll: true,
    clickScroll: true,
  },
};

interface ScrollProps {
  children: ReactNode;
  className?: string;
  /** Only vertical scrolling (the default for pages, nav and dialogs). */
  vertical?: boolean;
  'data-scroll'?: string;
  ref?: Ref<OverlayScrollbarsComponentRef<'div'>>;
}

/**
 * Scroll area with an overlay thumb that never takes layout space. Use it for the page, the sidebar,
 * dialogs and every inner scroll box instead of `overflow: auto`.
 */
export function Scroll({ children, className, vertical = true, ref, ...rest }: ScrollProps) {
  const options: PartialOptions = vertical ? { ...OPTIONS, overflow: { x: 'hidden' } } : OPTIONS;
  return (
    <OverlayScrollbarsComponent ref={ref} element="div" options={options} className={className} defer {...rest}>
      {children}
    </OverlayScrollbarsComponent>
  );
}
