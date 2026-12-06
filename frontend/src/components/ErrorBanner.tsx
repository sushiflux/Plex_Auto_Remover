import type { ReactNode } from 'react';
import { Notice } from './Notice';
import { reportText, type ErrorReport } from '../lib/errors';
import { useLang } from '../hooks/usePrefs';

interface ErrorBannerProps {
  report: ErrorReport;
  onDismiss?: () => void;
  /** Unfolded from the start (in table rows, busy answers). */
  defaultOpen?: boolean;
  inline?: boolean;
  /** Follow-up action shown under the headline. */
  action?: ReactNode;
}

/**
 * Error notice per the UI rules: the headline with its code stays visible, the arrow unfolds the full
 * message, error id and technical details, and the copy button copies all of it plus app version and time.
 */
export function ErrorBanner({ report, onDismiss, defaultOpen, inline, action }: ErrorBannerProps) {
  const { t } = useLang();
  return (
    <Notice
      tone="error"
      headline={report.headline}
      code={report.code}
      copyText={reportText(report)}
      onDismiss={onDismiss}
      defaultOpen={defaultOpen}
      inline={inline}
      action={action}
    >
      <p className="whitespace-pre-wrap">{report.message}</p>
      <span className="mono">
        {report.errorId ? `${t.errors.errorId}: ${report.errorId} · ` : ''}
        {report.status ? `HTTP ${report.status} · ` : ''}
        {report.version} · {report.at}
      </span>
      {report.details && (
        <pre className="mono mt-2 whitespace-pre-wrap break-words" style={{ fontSize: 12 }}>
          {report.details}
        </pre>
      )}
    </Notice>
  );
}
