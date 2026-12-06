import { useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Lock, MinusCircle, RefreshCw } from 'lucide-react';
import { api } from '../../api/endpoints';
import { ErrorBanner } from '../../components/ErrorBanner';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Toggle } from '../../components/Toggle';
import { useApp } from '../../hooks/AppContext';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';
import { versionLabel } from '../../lib/buildInfo';
import { fill, formatDay } from '../../lib/format';
import { renderNotice } from '../../lib/notices';
import { isCompletePin, makeRules } from '../../lib/rules';
import type { PlexUser, PlexUserStateStatus } from '../../types';

const COLS = 'md:grid-cols-[minmax(160px,1.6fr)_110px_minmax(150px,1.3fr)_140px_150px]';

function StatusChip({ status }: { status: PlexUserStateStatus }) {
  const { t } = useLang();
  const label = t.plexUsers.status[status];
  if (status === 'ok')
    return (
      <span className="chip ok">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        {label}
      </span>
    );
  if (status === 'error')
    return (
      <span className="chip err">
        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
        {label}
      </span>
    );
  if (status === 'pinRequired')
    return (
      <span className="chip pin">
        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
        {label}
      </span>
    );
  return (
    <span className="chip n">
      <MinusCircle className="w-3.5 h-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}

interface UserRowProps {
  user: PlexUser;
  pending: boolean;
  onToggle: (user: PlexUser, included: boolean) => void;
  onPinSaved: (user: PlexUser) => void;
}

function UserRow({ user, pending, onToggle, onPinSaved }: UserRowProps) {
  const { t, lang } = useLang();
  const notify = useNotices();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);
  const rules = makeRules(t);
  const name = user.name || fill(t.plexUsers.unnamed, { id: user.accountId });
  const showPin = user.kind === 'home' && (user.pinProtected || user.stateStatus === 'pinRequired' || user.hasPin);

  const savePin = async (clear: boolean) => {
    if (!clear && !isCompletePin(pin)) return;
    setBusy(clear ? 'clear' : 'save');
    try {
      const updated = await api.updatePlexUser(user.accountId, clear ? { clearPin: true } : { pin });
      setPin('');
      onPinSaved(updated);
      notify.ok(fill(clear ? t.plexUsers.pinClearedNote : t.plexUsers.pinSavedNote, { name }));
    } catch (err) {
      notify.error(t.plexUsers.pinFailed, err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="border-b border-[var(--c-border)] last:border-b-0" data-testid={`plex-user-${user.accountId}`}>
      <div className={`grid grid-cols-[minmax(0,1fr)_auto] ${COLS} gap-x-3 gap-y-1.5 items-center px-4 py-3 md:min-h-[56px]`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`avatar ${user.kind === 'owner' ? '' : 'alt'}`} aria-hidden="true">
            {(user.name || '#').charAt(0).toUpperCase()}
          </span>
          <b className="font-semibold break-words min-w-0">{name}</b>
        </div>
        <div className="md:order-none order-3 col-span-2 md:col-span-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="chip n">{t.plexUsers.kinds[user.kind]}</span>
          <span className="md:hidden text-xs muted">{user.lastActivityAt ? formatDay(user.lastActivityAt, lang, '') : t.plexUsers.never}</span>
        </div>
        <div className="hidden md:block text-[13px] muted">
          {user.lastActivityAt ? formatDay(user.lastActivityAt, lang, '') : t.plexUsers.never}
          {user.viewCount > 0 && <span className="block text-xs">{fill(t.plexUsers.views, { n: user.viewCount })}</span>}
        </div>
        <div className="md:order-none order-2 justify-self-end md:justify-self-start">
          <Toggle checked={user.included} disabled={pending} onChange={(v) => onToggle(user, v)} label={fill(t.plexUsers.counts, { name })} />
        </div>
        <div className="order-4 md:order-none col-span-2 md:col-span-1">
          <StatusChip status={user.stateStatus} />
        </div>
      </div>

      {user.stateStatus === 'error' && (
        <div className="px-4 py-3 bg-[var(--c-surface-alt)]">
          <ErrorBanner
            inline
            defaultOpen
            report={{
              headline: fill(t.plexUsers.errorHeadline, { name }),
              code: 'state_error',
              message: user.stateNotice ? renderNotice(user.stateNotice, lang, t) : (user.stateError ?? ''),
              at: new Date().toISOString(),
              version: versionLabel(),
            }}
          />
        </div>
      )}

      {showPin && (
        <div className="px-4 py-3 bg-[var(--c-surface-alt)]" data-testid={`plex-user-pin-${user.accountId}`}>
          <p className="text-[13px] mb-2">
            <b>{t.plexUsers.status.pinRequired}:</b> {fill(t.plexUsers.pinNeeded, { name })}
          </p>
          <div className="flex flex-wrap items-start gap-x-3">
            <Field
              className="w-[220px]"
              label={t.plexUsers.pinLabel}
              type="password"
              inputMode="numeric"
              maxLength={4}
              letterSpacing
              value={pin}
              onChange={(v) => setPin(v)}
              rule={rules.pin}
              autoComplete="new-password"
              help={user.hasPin ? t.plexUsers.pinStored : undefined}
            />
            <div className="flex gap-2 mt-[23px]">
              <Button variant="primary" size="sm" loading={busy === 'save'} aria-disabled={!isCompletePin(pin) || undefined} onClick={() => void savePin(false)}>
                {t.plexUsers.pinSave}
              </Button>
              {user.hasPin && (
                <Button variant="outline" size="sm" loading={busy === 'clear'} onClick={() => void savePin(true)}>
                  {t.plexUsers.pinClear}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PlexUsers() {
  const { t } = useLang();
  const { plexUsers, setPlexUsers, busy } = useApp();
  const notify = useNotices();
  const [reloading, setReloading] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set());
  const [showHidden, setShowHidden] = useState(false);

  const users = plexUsers ?? [];
  const regular = users.filter((u) => !u.hidden);
  const hidden = users.filter((u) => u.hidden);
  const included = regular.filter((u) => u.included).length;
  const errors = regular.filter((u) => u.stateStatus === 'error').length;
  const pins = regular.filter((u) => u.stateStatus === 'pinRequired').length;

  // Functional update: a second row saved while the first request is still running must not undo the first.
  const replace = (updated: PlexUser) =>
    setPlexUsers((prev) => (prev ?? []).map((u) => (u.accountId === updated.accountId ? updated : u)));

  const reload = async () => {
    setReloading(true);
    try {
      setPlexUsers(await api.refreshPlexUsers());
      notify.ok(t.plexUsers.refreshed);
    } catch (err) {
      notify.error(t.plexUsers.refreshFailed, err);
    } finally {
      setReloading(false);
    }
  };

  const toggle = async (user: PlexUser, value: boolean) => {
    setPendingIds((s) => new Set(s).add(user.accountId));
    try {
      replace(await api.updatePlexUser(user.accountId, { included: value }));
    } catch (err) {
      notify.error(fill(t.plexUsers.toggleFailed, { name: user.name || String(user.accountId) }), err);
    } finally {
      setPendingIds((s) => {
        const next = new Set(s);
        next.delete(user.accountId);
        return next;
      });
    }
  };

  const summary = [
    fill(t.plexUsers.summary, { total: regular.length, included }),
    errors > 0 ? fill(t.plexUsers.summaryErrors, { n: errors }) : '',
    pins > 0 ? fill(t.plexUsers.summaryPins, { n: pins }) : '',
  ].filter(Boolean);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <p className="font-medium">{summary.join(' · ')}</p>
          <p className="muted text-[13px] mt-0.5">{t.plexUsers.intro}</p>
        </div>
        <Button variant="outline" data-hint="pu-refresh" loading={reloading} aria-disabled={(busy !== null && !reloading) || undefined} icon={<RefreshCw className="w-4 h-4" />} onClick={() => void (busy === null && reload())}>
          {t.plexUsers.reload}
        </Button>
      </div>

      <section className="card !p-0" data-hint="pu-table">
        {users.length === 0 ? (
          <p className="muted text-center p-8">{t.plexUsers.empty}</p>
        ) : (
          <>
            <div className={`hidden md:grid ${COLS} gap-x-3 px-4 py-2.5 border-b border-[var(--c-border)] text-xs font-semibold muted`}>
              <span>{t.plexUsers.colUser}</span>
              <span>{t.plexUsers.colKind}</span>
              <span>{t.plexUsers.colLast}</span>
              <span>{t.plexUsers.colCounts}</span>
              <span>{t.plexUsers.colStatus}</span>
            </div>
            {regular.map((u) => (
              <UserRow key={u.accountId} user={u} pending={pendingIds.has(u.accountId)} onToggle={toggle} onPinSaved={replace} />
            ))}
            {hidden.length > 0 && (
              <>
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-4 min-h-[44px] text-[13px] font-semibold text-[var(--c-accent-text)] border-t border-[var(--c-border)] hover:underline"
                  aria-expanded={showHidden}
                  onClick={() => setShowHidden((v) => !v)}
                >
                  {showHidden ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  {showHidden ? t.plexUsers.hideHidden : fill(t.plexUsers.showHidden, { n: hidden.length })}
                </button>
                {showHidden && (
                  <>
                    <p className="px-4 pb-2 text-xs muted">{t.plexUsers.hiddenNote}</p>
                    {hidden.map((u) => (
                      <UserRow key={u.accountId} user={u} pending={pendingIds.has(u.accountId)} onToggle={toggle} onPinSaved={replace} />
                    ))}
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
