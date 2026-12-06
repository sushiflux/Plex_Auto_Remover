import { PageHeader } from '../components/PageHeader';
import { Button } from '../components/Button';
import { useApp } from '../hooks/AppContext';
import { useAuth } from '../hooks/AuthContext';
import { useLang } from '../hooks/usePrefs';
import { renderNotice } from '../lib/notices';
import { formatDate } from '../lib/format';

export function Whitelist() {
  const { t, lang } = useLang();
  const { whitelist, removeWhitelist } = useApp();
  const { isAdmin } = useAuth();
  return (
    <div>
      <PageHeader title={t.whitelist.title} subtitle={t.whitelist.subtitle} />
      <div data-hint="wl-list">
        {whitelist.length === 0 ? (
          <div className="card text-center muted !py-8">{t.whitelist.empty}</div>
        ) : (
          <div className="card !p-0 divide-y divide-[var(--c-border)]">
            {whitelist.map((entry) => (
              <div key={entry.id} className="p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-medium">{entry.title}</div>
                  <div className="text-xs muted">
                    {t.whitelist.mediaTypes[entry.mediaType] ?? entry.mediaType} · {entry.reasonNotice ? renderNotice(entry.reasonNotice, lang, t) : (t.whitelist.sources[entry.reason] ?? entry.reason)} · {formatDate(entry.createdAt, lang, '-')}
                  </div>
                </div>
                {isAdmin && (
                  <Button variant="text-danger" size="sm" onClick={() => void removeWhitelist(entry)}>
                    {t.whitelist.remove}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
