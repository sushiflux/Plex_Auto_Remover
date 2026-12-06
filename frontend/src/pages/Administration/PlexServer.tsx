import { useState } from 'react';
import { CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react';
import { api } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SettingsCard } from '../../components/SettingsCard';
import { serverFieldOf, useSettings } from '../../hooks/SettingsContext';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';
import { fill } from '../../lib/format';
import type { TestPlexResult } from '../../types';

/** Short reason of a failed connection test for the field (fits the reserved slot); undefined for other errors. */
function shortReason(err: unknown, t: ReturnType<typeof useLang>['t']): { field: string; text: string } | undefined {
  if (!(err instanceof ApiError)) return undefined;
  const r = t.plexServer.reasons;
  if (err.code === 'plex_unauthorized') return { field: 'plexToken', text: r.unauthorized };
  if (err.code !== 'plex_unreachable') return undefined;
  const kind = err.params.kind;
  if (kind === 'timeout') return { field: 'plexUrl', text: r.timeout };
  if (kind === 'httpError') return { field: 'plexUrl', text: fill(r.httpError, { httpStatus: err.params.httpStatus ?? '' }) };
  if (kind === 'badResponse') return { field: 'plexUrl', text: r.badResponse };
  return { field: 'plexUrl', text: r.unreachable };
}

export function PlexServer() {
  const { t } = useLang();
  const { draft, update, errors, serverErrors, setServerError, rules, hasPlexToken } = useSettings();
  const notify = useNotices();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestPlexResult | null>(null);

  const blocked = Boolean(errors.plexUrl || errors.plexToken);

  const test = async () => {
    if (blocked) return;
    setTesting(true);
    try {
      setResult(await api.testPlex(draft.plexUrl.trim(), draft.plexToken.trim()));
    } catch (err) {
      setResult(null);
      const short = shortReason(err, t);
      const field = err instanceof ApiError ? serverFieldOf(err) : undefined;
      if (short) {
        // The long sentence would grow the reserved slot: a short reason at the field, the complete text in the notice.
        setServerError(short.field, short.text);
        notify.error(t.plexServer.testFailed, err);
      } else if (err instanceof ApiError && field) {
        // An answer that names its field (e.g. a changed address needs the token again) shows there instead of a banner.
        setServerError(field, err.displayMessage);
      } else notify.error(t.plexServer.testFailed, err);
    } finally {
      setTesting(false);
    }
  };

  const deletionWarn = result && draft.deletionMethod === 'plex' && !result.allowMediaDeletion;

  return (
    <SettingsCard title={t.plexServer.intro} className="max-w-3xl">
      <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
        <Field
          label={t.plexServer.url}
          type="url"
          inputMode="url"
          value={draft.plexUrl}
          placeholder={t.plexServer.urlPlaceholder}
          onChange={(v) => update({ plexUrl: v })}
          rule={rules.plexUrl}
          serverError={serverErrors.plexUrl}
          data-hint="srv-url"
        />
        <Field
          label={t.plexServer.token}
          type="password"
          value={draft.plexToken}
          placeholder={hasPlexToken ? t.plexServer.tokenSaved : t.plexServer.tokenNew}
          onChange={(v) => update({ plexToken: v })}
          rule={rules.plexToken}
          serverError={serverErrors.plexToken}
          help={hasPlexToken ? `${t.plexServer.tokenStored} ${t.plexServer.tokenNewUrl}` : undefined}
          autoComplete="new-password"
        />
      </div>
      <p className="muted text-xs leading-relaxed max-w-2xl">
        {t.plexServer.tokenHelp}{' '}
        <a
          href="https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/"
          target="_blank"
          rel="noopener noreferrer"
          className="link"
        >
          {t.plexServer.tokenGuide} ↗
        </a>
      </p>

      <div className="mt-4">
        <Button variant="outline" data-hint="srv-test" loading={testing} aria-disabled={blocked || undefined} onClick={() => void test()}>
          {t.plexServer.test}
        </Button>
      </div>

      {/* Result slot: the outer box reserves the room (invisible), the tinted panel only is as tall as its content. */}
      <div className="mt-4 min-h-[176px] sm:min-h-[148px]" aria-live="polite" data-testid="plex-test-result">
        <div className="rounded-[var(--r-control)] border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-4">
        {!result ? (
          <p className="muted text-[13px]">{t.plexServer.testPending}</p>
        ) : (
          <div className="space-y-2 text-[13px]">
            <div className="flex items-start gap-2 font-semibold text-[var(--c-success)]">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{fill(t.plexServer.connected, { name: result.serverName ?? 'Plex' })}</span>
            </div>
            <div className="muted pl-6">{fill(t.plexServer.connectedMeta, { version: result.version ?? '-', platform: result.platform ?? '-' })}</div>
            <div className={`flex items-start gap-2 pl-0 font-medium ${result.allowMediaDeletion ? 'text-[var(--c-success)]' : 'text-[var(--c-accent-text)]'}`}>
              {result.allowMediaDeletion ? <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}
              <span>{result.allowMediaDeletion ? t.plexServer.allowDeletionOn : t.plexServer.allowDeletionOff}</span>
            </div>
            {(deletionWarn || draft.deletionMethod === 'filesystem') && (
              <p className={deletionWarn ? 'text-[var(--c-accent-text)] pl-6' : 'muted pl-6'}>
                {deletionWarn ? t.plexServer.allowDeletionWarn : t.plexServer.allowDeletionNote}
              </p>
            )}
          </div>
        )}
        </div>
      </div>
    </SettingsCard>
  );
}
