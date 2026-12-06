import { PageHeader } from '../components/PageHeader';
import { useApp } from '../hooks/AppContext';
import { useLang } from '../hooks/usePrefs';
import { formatBytes, formatDate } from '../lib/format';
import { renderNotice } from '../lib/notices';
import type { DeletionLog, LogOutcome } from '../types';

const TAG: Record<LogOutcome, string> = { deleted: 'tag g', dryRun: 'tag a', failed: 'tag d', skipped: 'tag' };

/** Rows written before the outcome field existed fall back to the old flags. */
function outcomeOf(e: DeletionLog): LogOutcome {
  if (e.outcome) return e.outcome;
  if (!e.succeeded) return 'failed';
  return e.wasDryRun ? 'dryRun' : 'deleted';
}

export function Logs() {
  const { t, lang } = useLang();
  const { logs } = useApp();
  return (
    <div>
      <PageHeader title={t.logs.title} subtitle={t.logs.subtitle} />
      <div data-hint="log-list">
        {logs.length === 0 ? (
          <div className="card text-center muted !py-8">{t.logs.empty}</div>
        ) : (
          <div className="card !p-0 divide-y divide-[var(--c-border)]">
            {logs.map((entry) => {
              const outcome = outcomeOf(entry);
              return (
                <div key={entry.id} className="cv-auto">
                  <div className="p-4 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium">{entry.title}</span>
                        <span className={TAG[outcome]}>{t.logs[outcome]}</span>
                        <span className="text-xs muted">{entry.method === 'plex' ? t.logs.methodPlex : t.logs.methodFilesystem}</span>
                      </div>
                      <div className="text-xs mono muted break-all">{entry.filePath}</div>
                      {entry.errorMessage && (
                        <div className="text-xs text-[var(--c-danger-text)] [overflow-wrap:anywhere]">
                          {entry.notice ? renderNotice(entry.notice, lang, t) : entry.errorMessage}
                          {entry.reason && <span className="mono muted"> ({entry.reason})</span>}
                        </div>
                      )}
                    </div>
                    <div className="text-right text-xs muted shrink-0">
                      <div className="font-semibold text-[var(--c-text)]">{formatBytes(entry.fileSizeBytes)}</div>
                      <div>{formatDate(entry.executedAt, lang, '-')}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
