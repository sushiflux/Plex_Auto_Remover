import { useState } from 'react';
import { ensureSession } from '../api/session';
import { AlertTriangle, Film, Tv } from 'lucide-react';
import { useApp } from '../hooks/AppContext';
import { useLang } from '../hooks/usePrefs';
import { fill, formatDay } from '../lib/format';
import { renderNotice } from '../lib/notices';
import type { MediaCandidate, Notice } from '../types';

/** Poster from the candidate's own thumbUrl; falls back to an icon when there is none or it fails to load. */
export function Poster({ item, className, iconClass }: { item: MediaCandidate; className?: string; iconClass?: string }) {
  // Keyed by the URL, so a poster that failed once is tried again when the candidate gets a new one.
  return <PosterImage key={`${item.id}:${item.thumbUrl ?? ''}`} item={item} className={className} iconClass={iconClass} />;
}

function PosterImage({ item, className, iconClass }: { item: MediaCandidate; className?: string; iconClass?: string }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The <img> request has no retry logic. On the first failure make sure the access ticket is valid (the shared silent
  // refresh runs when it expired), then load once more with a changed URL; only a second failure shows the icon.
  const onError = () => {
    if (attempt > 0) {
      setFailed(true);
      return;
    }
    ensureSession(5_000)
      .then(() => setAttempt(1))
      .catch(() => setFailed(true));
  };
  if (item.thumbUrl && !failed) {
    const src = attempt > 0 ? `${item.thumbUrl}${item.thumbUrl.includes('?') ? '&' : '?'}r=${attempt}` : item.thumbUrl;
    return <img src={src} alt="" className={className} loading="lazy" onError={onError} />;
  }
  const Icon = item.mediaType === 'show' ? Tv : Film;
  return (
    <div className={`${className ?? ''} flex items-center justify-center bg-[var(--c-surface-alt)] text-[var(--c-text-muted)]`} aria-hidden="true">
      <Icon className={iconClass ?? 'w-6 h-6'} />
    </div>
  );
}

type ActivityState = 'seen' | 'started' | 'never';
interface ActivityRow {
  key: string;
  name: string;
  state: ActivityState;
  date: string | null;
  views: number;
  fromState: boolean;
}

/**
 * Who watched this title and when: one line per counting user. Users with activity come from the candidate;
 * counting users without any activity are shown as "never watched".
 */
function useActivityRows(item: MediaCandidate): ActivityRow[] {
  const { plexUsers } = useApp();
  const rows: ActivityRow[] = item.userActivity.map((a) => ({
    key: String(a.accountId),
    name: a.name || `#${a.accountId}`,
    state: a.inProgress ? 'started' : a.lastViewedAt ? 'seen' : 'never',
    date: a.lastViewedAt,
    views: a.viewCount,
    fromState: a.source === 'state',
  }));
  const seen = new Set(item.userActivity.map((a) => a.accountId));
  for (const u of plexUsers ?? []) {
    if (!u.included || u.hidden || seen.has(u.accountId)) continue;
    rows.push({ key: String(u.accountId), name: u.name, state: 'never', date: null, views: 0, fromState: false });
  }
  return rows;
}

export function ActivityList({ item, compact }: { item: MediaCandidate; compact?: boolean }) {
  const { t, lang } = useLang();
  const rows = useActivityRows(item);
  if (rows.length === 0) return null;
  return (
    <ul className={compact ? 'space-y-0.5' : 'flex flex-wrap gap-x-4 gap-y-1'} aria-label={t.candidates.activityTitle}>
      {rows.map((r) => {
        const date = formatDay(r.date, lang, '');
        const text =
          r.state === 'never'
            ? fill(t.candidates.activityNever, { name: r.name })
            : r.state === 'started'
              ? fill(t.candidates.activityStarted, { name: r.name }) + (date ? ` · ${date}` : '')
              : fill(t.candidates.activitySeen, { name: r.name, date });
        return (
          <li key={r.key} className={`text-xs [overflow-wrap:anywhere] ${r.state === 'started' ? 'text-[var(--c-accent-text)] font-medium' : 'muted'}`}>
            {text}
            {r.state === 'seen' && r.views > 1 && ` · ${fill(t.candidates.activityViews, { n: r.views })}`}
            {r.fromState && <span className="opacity-80"> ({t.candidates.sourceState})</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function CandidateWarnings({ warnings }: { warnings: Notice[] }) {
  const { t, lang } = useLang();
  if (warnings.length === 0) return null;
  return (
    <ul className="space-y-1" aria-label={t.candidates.warningsTitle}>
      {warnings.map((w, i) => (
        <li key={i} className="flex gap-1.5 text-xs text-[var(--c-accent-text)]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
          <span>{renderNotice(w, lang, t)}</span>
        </li>
      ))}
    </ul>
  );
}
