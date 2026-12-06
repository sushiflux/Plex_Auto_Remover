import type { ReactNode } from 'react';
import { BookOpen, HelpCircle } from 'lucide-react';
import { Tip } from './Tip';
import { requestHints } from '../helper/helperEvents';
import { setDialog } from '../lib/router';
import { useLang } from '../hooks/usePrefs';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Page actions; the "?" (hints) and manual buttons always come last. */
  actions?: ReactNode;
  /** Stays visible while the page scrolls (long lists with a toolbar). */
  sticky?: boolean;
}

/** Title, subtitle, page actions and the always-present help buttons: one header for every page. */
export function PageHeader({ title, subtitle, actions, sticky }: PageHeaderProps) {
  const { t } = useLang();
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-3 mb-5 ${
        sticky ? 'sm:sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-4 sm:-mt-6 pt-4 sm:pt-6 pb-4 mb-5 bg-[var(--c-bg)] border-b border-[var(--c-border)]' : ''
      }`}
    >
      <div className="min-w-0 flex-1 basis-[200px] order-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="muted mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="order-3 sm:order-2 w-full sm:w-auto flex flex-wrap items-center gap-2">{actions}</div>}
      <div className="order-2 sm:order-3 flex items-center ml-auto sm:ml-0">
        <span className="flex items-center">
          <Tip label={t.nav.help}>
            <button type="button" className="icon-btn" data-hint="help" onClick={requestHints}>
              <HelpCircle className="w-5 h-5" />
            </button>
          </Tip>
          <Tip label={t.nav.manual}>
            <button type="button" className="icon-btn" data-hint="manual" onClick={() => setDialog('manual', true)}>
              <BookOpen className="w-5 h-5" />
            </button>
          </Tip>
        </span>
      </div>
    </div>
  );
}
