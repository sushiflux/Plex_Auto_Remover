import { useState, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CopyButton } from './CopyButton';
import { Scroll } from './Scroll';
import { useLang } from '../hooks/usePrefs';

export type NoticeTone = 'error' | 'warn' | 'ok';

export interface NoticeProps {
  tone: NoticeTone;
  /** Short line that always stays visible. For errors: what failed. */
  headline: string;
  /** Error code, shown in monospace next to the headline. */
  code?: string;
  /** Detailed content that unfolds with the arrow. Omit when there is nothing more to say. */
  children?: ReactNode;
  /** Complete text the copy button puts on the clipboard (also while collapsed). */
  copyText: string;
  defaultOpen?: boolean;
  /** Always-visible follow-up action under the headline (e.g. "Scan now"), not part of the unfolded details. */
  action?: ReactNode;
  onDismiss?: () => void;
  /** Laid over the page (default) or sitting inside a table row / card. */
  inline?: boolean;
  'data-testid'?: string;
}

const ICON = { error: AlertCircle, warn: AlertTriangle, ok: CheckCircle2 } as const;

/**
 * The one notice component: headline (with code) that never gets cut, an arrow that unfolds the
 * details, a copy button for the complete text and an optional dismiss button.
 */
export function Notice({ tone, headline, code, children, copyText, defaultOpen = false, action, onDismiss, inline, ...rest }: NoticeProps) {
  const { t } = useLang();
  const [open, setOpen] = useState(defaultOpen);
  const Icon = ICON[tone];
  const hasBody = children !== undefined && children !== null && children !== false;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`notice ${tone === 'warn' ? 'warn' : tone === 'ok' ? 'ok' : ''} ${inline ? 'inline' : ''}`}
      data-testid={rest['data-testid']}
    >
      <div className="notice-h">
        <span className="head">
          <Icon className="w-4 h-4 inline -mt-0.5 mr-1.5" aria-hidden="true" />
          {headline}
          {code && <span className="mono font-normal"> ({code})</span>}
        </span>
        {tone !== 'ok' && <CopyButton getText={() => copyText} />}
        {hasBody && (
          <button
            type="button"
            className="icon-btn sm"
            aria-expanded={open}
            aria-label={t.common.details}
            onClick={() => setOpen((v) => !v)}
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
        {onDismiss && (
          <button type="button" className="icon-btn sm" aria-label={t.common.dismiss} onClick={onDismiss}>
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {action && <div className="px-[14px] pb-2.5">{action}</div>}
      <AnimatePresence initial={false}>
        {open && hasBody && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            style={{ overflow: 'hidden' }}
          >
            <Scroll className="max-h-[40vh]">
              <div className="notice-b">{children}</div>
            </Scroll>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
