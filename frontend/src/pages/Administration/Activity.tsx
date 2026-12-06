import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { adminApi } from '../../api/auth';
import { Button } from '../../components/Button';
import { Scroll } from '../../components/Scroll';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';
import { fill, formatBytes, formatDate } from '../../lib/format';
import { navigate, useSearch } from '../../lib/router';
import { settingLabels } from '../../lib/settingLabels';
import type { ActivityEntry, ActivityPage, AdminUser, Lang } from '../../types';

type Category = 'auth' | 'security' | 'user' | 'deletion' | 'scan' | 'settings' | 'plex';

/** Area of every action code of the activity log (see backend/API.md). */
const CATEGORY: Record<string, Category> = {
  setup_completed: 'auth',
  setup_failed: 'auth',
  login_succeeded: 'auth',
  login_failed: 'auth',
  account_locked: 'auth',
  logout: 'auth',
  refresh_token_reuse: 'auth',
  password_changed: 'security',
  password_reset: 'security',
  two_factor_enabled: 'security',
  two_factor_disabled: 'security',
  two_factor_reset: 'security',
  recovery_codes_regenerated: 'security',
  recovery_code_used: 'security',
  enforce_2fa_changed: 'security',
  user_created: 'user',
  user_deleted: 'user',
  user_role_changed: 'user',
  user_disabled: 'user',
  user_enabled: 'user',
  deletion: 'deletion',
  candidate_kept: 'deletion',
  whitelist_removed: 'deletion',
  scan_started: 'scan',
  scan_finished: 'scan',
  scan_failed: 'scan',
  settings_changed: 'settings',
  plex_user_changed: 'plex',
  plex_users_refreshed: 'plex',
};

const CATEGORY_ORDER: Category[] = ['auth', 'security', 'user', 'deletion', 'scan', 'settings', 'plex'];
const FAILURES = new Set(['setup_failed', 'login_failed', 'account_locked', 'refresh_token_reuse', 'scan_failed']);
const PERIODS = ['day', 'week', 'month', 'all'] as const;
type Period = (typeof PERIODS)[number];
const PAGE_SIZE = 50;
const COLS = 'md:grid-cols-[150px_120px_120px_minmax(0,1fr)_44px]';

function tagClass(action: string): string {
  if (FAILURES.has(action)) return 'tag d';
  const cat = CATEGORY[action];
  if (cat === 'deletion') return 'tag d';
  if (cat === 'scan') return 'tag g';
  return cat === 'user' || cat === 'security' || cat === 'settings' || cat === 'plex' ? 'tag a' : 'tag';
}

function SelectBox({ label, value, onChange, children, className }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode; className?: string }) {
  return (
    <label className={`relative block ${className ?? ''}`}>
      <span className="sr-only">{label}</span>
      <select className="input appearance-none !pr-9" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <ChevronDown className="w-4 h-4 absolute right-3 top-[14px] pointer-events-none muted" aria-hidden="true" />
    </label>
  );
}

/** Readable text of one entry in the UI language: the action code's template filled with target and details. */
type Strings = ReturnType<typeof useLang>['t'];

function describe(entry: ActivityEntry, t: Strings): string {
  const d = entry.details ?? {};
  // Some entries carry less detail than the usual template expects: use the variant that fits what is there.
  const variant =
    entry.action === 'login_failed' && d.reason === 'locked'
      ? 'login_failed_locked'
      : entry.action === 'login_failed' && typeof d.streak !== 'number'
        ? 'login_failed_nostreak'
        : entry.action === 'account_locked' && typeof d.network === 'string'
          ? 'account_locked_network'
          : entry.action;
  const template = t.activity.actions[variant] ?? t.activity.actions[entry.action];
  if (!template) return entry.action;
  const values = t.activity.values as Record<string, string>;
  const vars: Record<string, string | number> = { target: entry.target ?? '' };
  for (const [k, v] of Object.entries(entry.details ?? {})) {
    // Changed settings are named like the settings pages, not by their API keys.
    if (k === 'keys' && Array.isArray(v)) vars[k] = v.map((x) => settingLabels(t)[String(x)] ?? String(x)).join(', ');
    else if (Array.isArray(v)) vars[k] = v.join(', ');
    else if (typeof v === 'boolean') vars[k] = v ? t.common.yes : t.common.no;
    else if (typeof v === 'string') vars[k] = values[v] ?? v;
    else if (v !== null && v !== undefined) vars[k] = String(v);
  }
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m));
}

/** What the target column of an action names, to label it. */
function targetKind(action: string): 'user' | 'title' | 'plexUser' | 'settings' | 'other' {
  if (action === 'settings_changed') return 'settings';
  if (action === 'plex_user_changed') return 'plexUser';
  if (action === 'deletion' || action === 'candidate_kept' || action === 'whitelist_removed') return 'title';
  if (CATEGORY[action] === 'auth' || CATEGORY[action] === 'user' || CATEGORY[action] === 'security') return 'user';
  return 'other';
}

interface DetailRow {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
}

/** One value of an entry's details in the UI language: enums translated, flags as yes/no, sizes and dates formatted. */
function detailValue(key: string, v: unknown, t: Strings, lang: Lang): string {
  const values = t.activity.values as Record<string, string>;
  if (Array.isArray(v)) return v.map((x) => detailValue(key, x, t, lang)).join(', ');
  if (typeof v === 'boolean') return v ? t.common.yes : t.common.no;
  if (typeof v === 'number') return key === 'totalBytes' || key === 'sizeBytes' ? formatBytes(v) : String(v);
  if (typeof v === 'string') {
    if (key === 'tokenCreatedAt') return formatDate(v, lang, v);
    if (key === 'keys') return settingLabels(t)[v] ?? v;
    if (key === 'reason') return values[v] ?? v;
    if (key === 'code') return (t.errorsEn as Record<string, string | undefined>)[v] && lang === 'en' ? `${(t.errorsEn as Record<string, string>)[v]} (${v})` : v;
    return values[v] ?? v;
  }
  if (v === null || v === undefined) return '';
  return JSON.stringify(v);
}

/**
 * The rows of the expanded details: every key with a readable label and value, before/after values combined into one
 * row, setting keys named like the settings pages. Keys this version does not know show as they are, never hidden.
 */
function detailRows(entry: ActivityEntry, t: Strings, lang: Lang): DetailRow[] {
  const rows: DetailRow[] = [];
  const labels = t.activity.detailKeys;
  const details: Record<string, unknown> = { ...(entry.details ?? {}) };

  rows.push({ key: 'action', label: t.activity.detailAction, value: t.activity.names[entry.action] ?? entry.action });
  if (entry.target) {
    const kind = targetKind(entry.action);
    rows.push({
      key: 'target',
      label: t.activity.detailTargets[kind],
      value: entry.action === 'settings_changed' && entry.target === 'settings' ? t.activity.detailSettingsTarget : entry.target,
    });
  }
  if (entry.ip) rows.push({ key: 'ip', label: t.activity.ip, value: entry.ip, mono: true });

  // Role change: one row "Role: Viewer -> Admin" instead of two bare keys.
  if (entry.action === 'user_role_changed' && typeof details.from === 'string' && typeof details.to === 'string') {
    rows.push({ key: 'role', label: labels.role, value: `${detailValue('role', details.from, t, lang)} → ${detailValue('role', details.to, t, lang)}` });
    delete details.from;
    delete details.to;
  }
  if (entry.action === 'settings_changed' && Array.isArray(details.keys)) {
    rows.push({ key: 'keys', label: t.activity.detailChanged, value: detailValue('keys', details.keys, t, lang) });
    delete details.keys;
  }

  for (const [k, v] of Object.entries(details)) {
    if (v === null || v === undefined) continue;
    rows.push({
      key: k,
      label: labels[k] ?? k,
      value: detailValue(k, v, t, lang),
      mono: !(k in labels) || typeof v === 'string' && (k === 'ratingKey' || k === 'familyId' || k === 'network'),
    });
  }
  return rows;
}

function periodFrom(period: Period): string | undefined {
  const hours = { day: 24, week: 24 * 7, month: 24 * 30, all: 0 }[period];
  return hours ? new Date(Date.now() - hours * 3600_000).toISOString() : undefined;
}

export function Activity() {
  const { t, lang } = useLang();
  const notify = useNotices();
  const p = new URLSearchParams(useSearch());
  const period = (PERIODS as readonly string[]).includes(p.get('period') ?? '') ? (p.get('period') as Period) : 'week';
  const user = p.get('user') ?? '';
  // The "System" choice (scheduler) is its own filter on the server, not a user name. Old links with user=System keep working.
  const systemFilter = user.toLowerCase() === 'system';
  const action = p.get('action') ?? '';
  const page = Math.max(1, Number(p.get('page')) || 1);

  const [data, setData] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const seq = useRef(0);

  useEffect(() => {
    adminApi.users().then(setUsers).catch(() => undefined);
  }, []);

  useEffect(() => {
    const mine = ++seq.current;
    setLoading(true);
    adminApi
      .activity({ from: periodFrom(period), ...(systemFilter ? { actor: 'system' as const } : { userName: user }), action, page, pageSize: PAGE_SIZE })
      .then((res) => {
        if (mine === seq.current) setData(res);
      })
      .catch((err) => {
        if (mine === seq.current) notify.error(t.activity.loadFailed, err);
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, user, action, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const setParam = (patch: Record<string, string | null>) => navigate({ page: null, ...patch });
  const userOptions = useMemo(() => {
    const names = new Set(users.map((u) => u.userName).filter((n) => n.toLowerCase() !== 'system'));
    if (user && !systemFilter && !names.has(user)) names.add(user);
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [users, user, systemFilter]);

  const actionsByCategory = CATEGORY_ORDER.map((c) => ({ c, codes: Object.keys(CATEGORY).filter((k) => CATEGORY[k] === c) }));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4" data-hint="act-filters">
        <SegmentedTabs
          mode="choice"
          ariaLabel={t.activity.period}
          value={period}
          onChange={(v) => setParam({ period: v === 'week' ? null : v })}
          items={PERIODS.map((id) => ({ id, label: t.activity.periods[id] }))}
        />
        <SelectBox label={t.activity.user} value={systemFilter ? 'System' : user} onChange={(v) => setParam({ user: v || null })} className="w-full sm:w-[200px]">
          <option value="">{t.activity.allUsers}</option>
          <option value="System">{t.activity.system}</option>
          {userOptions.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </SelectBox>
        <SelectBox label={t.activity.action} value={action} onChange={(v) => setParam({ action: v || null })} className="w-full sm:w-[260px]">
          <option value="">{t.activity.allActions}</option>
          {actionsByCategory.map(({ c, codes }) => (
            <optgroup key={c} label={t.activity.categories[c]}>
              {codes.map((code) => (
                <option key={code} value={code}>
                  {t.activity.names[code] ?? code}
                </option>
              ))}
            </optgroup>
          ))}
        </SelectBox>
      </div>

      <section className="card !p-0" data-hint="act-table" data-testid="activity-table">
        <div className={`hidden md:grid ${COLS} gap-x-3 px-4 py-2.5 border-b border-[var(--c-border)] text-xs font-semibold muted`}>
          <span>{t.activity.colWhen}</span>
          <span>{t.activity.colWho}</span>
          <span>{t.activity.colArea}</span>
          <span>{t.activity.colWhat}</span>
          <span className="sr-only">{t.activity.colDetails}</span>
        </div>
        <div className="min-h-[200px]" aria-busy={loading}>
          {data && data.items.length === 0 && <p className="muted text-center p-8">{t.activity.empty}</p>}
          {data?.items.map((e) => {
            const expanded = open.has(e.id);
            const cat = CATEGORY[e.action];
            return (
              <div key={e.id} className="border-b border-[var(--c-border)] last:border-b-0 cv-auto" data-testid={`activity-${e.action}`}>
                <div className={`grid grid-cols-[minmax(0,1fr)_44px] ${COLS} gap-x-3 gap-y-1 items-center px-4 py-2 md:min-h-[48px]`}>
                  <span className="text-xs muted md:text-[13px] whitespace-nowrap">{formatDate(e.at, lang, '')}</span>
                  {/* The scheduler is the entry without a user id; a real account that happens to be named "System" keeps its name. */}
                  <b className="font-semibold break-words order-3 md:order-none col-span-2 md:col-span-1">{e.userId === null && e.userName === 'System' ? t.activity.system : e.userName || t.activity.unknownActor}</b>
                  <span className="order-4 md:order-none col-span-2 md:col-span-1">
                    <span className={tagClass(e.action)}>{cat ? t.activity.categories[cat] : e.action}</span>
                  </span>
                  <span className="order-5 md:order-none col-span-2 md:col-span-1 break-words">{describe(e, t)}</span>
                  <button
                    type="button"
                    className="icon-btn sm order-2 md:order-none row-start-1 col-start-2 md:row-start-auto md:col-start-auto"
                    aria-expanded={expanded}
                    aria-label={t.activity.detailsToggle}
                    onClick={() =>
                      setOpen((s) => {
                        const n = new Set(s);
                        if (n.has(e.id)) n.delete(e.id);
                        else n.add(e.id);
                        return n;
                      })
                    }
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                </div>
                {expanded && (
                  <div className="px-4 py-3 bg-[var(--c-surface-alt)] text-xs">
                    <Scroll className="max-h-60">
                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
                        {detailRows(e, t, lang).map((r) => (
                          <div key={r.key} className="contents">
                            <dt className="muted">{r.label}</dt>
                            <dd className={`break-words ${r.mono ? 'mono' : ''}`}>{r.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </Scroll>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[var(--c-border)] min-h-[60px]">
          <span className="text-[13px] muted" aria-live="polite">
            {data ? `${fill(t.activity.total, { n: data.total })} · ${fill(t.activity.page, { page: data.page, pages })}` : ''}
            {loading && <span className="ml-2">{t.activity.loading}</span>}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon={<ChevronLeft className="w-4 h-4" />} aria-disabled={page <= 1 || undefined} onClick={() => page > 1 && navigate({ page: String(page - 1) })}>
              {t.activity.prev}
            </Button>
            <Button variant="outline" size="sm" aria-disabled={page >= pages || undefined} onClick={() => page < pages && navigate({ page: String(page + 1) })}>
              {t.activity.next}
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </section>
      <p className="muted text-xs mt-3 flex items-center gap-1.5">
        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
        {t.activity.note}
      </p>
    </div>
  );
}
