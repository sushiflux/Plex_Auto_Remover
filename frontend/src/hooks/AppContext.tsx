import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useConfirm } from '../components/ConfirmDialog';
import { DeleteResultBody } from '../components/DeleteResultBody';
import { fill, formatBytes } from '../lib/format';
import { renderNotice } from '../lib/notices';
import { setBuildInfo } from '../lib/buildInfo';
import { goTo, parseRoute } from '../lib/router';
import { useAuth } from './AuthContext';
import { useNotices } from './useNotices';
import { useLang } from './usePrefs';
import type {
  AppMeta,
  AppSettingsDto,
  BusyOperation,
  DashboardStats,
  DeletionLog,
  MediaCandidate,
  PlexLibrarySection,
  PlexUser,
  UpdateCheckResult,
  WhitelistEntry,
} from '../types';

interface AppValue {
  meta: AppMeta | null;
  stats: DashboardStats | null;
  candidates: MediaCandidate[];
  whitelist: WhitelistEntry[];
  logs: DeletionLog[];
  settings: AppSettingsDto | null;
  libraries: PlexLibrarySection[];
  plexUsers: PlexUser[] | null;
  /** Accepts a functional update, so parallel row saves never overwrite each other with a stale list. */
  setPlexUsers: (update: PlexUser[] | null | ((prev: PlexUser[] | null) => PlexUser[] | null)) => void;
  updateInfo: UpdateCheckResult | null;
  setUpdateInfo: (info: UpdateCheckResult) => void;
  /** True until the first load finished (successfully or not). */
  loading: boolean;
  /** A failure of the first load that gets a full-page status screen. */
  fatal: ApiError | null;
  retry: () => void;
  reload: () => Promise<void>;
  busy: BusyOperation;
  selectedIds: Set<number>;
  setSelectedIds: (update: (prev: Set<number>) => Set<number>) => void;
  scanning: boolean;
  deleting: boolean;
  scan: () => Promise<void>;
  deleteSelected: () => Promise<void>;
  keep: (candidate: MediaCandidate) => Promise<void>;
  removeWhitelist: (entry: WhitelistEntry) => Promise<void>;
  confirm: ReturnType<typeof useConfirm>['confirm'];
}

const AppContext = createContext<AppValue | null>(null);

const FATAL_STATUSES = [0, 401, 403, 429, 500, 503];

export function AppProvider({ children }: { children: ReactNode }) {
  const { t, lang } = useLang();
  const notify = useNotices();
  const { confirm, dialog } = useConfirm();
  const { isAdmin } = useAuth();

  const [meta, setMeta] = useState<AppMeta | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [candidates, setCandidates] = useState<MediaCandidate[]>([]);
  const [whitelist, setWhitelist] = useState<WhitelistEntry[]>([]);
  const [logs, setLogs] = useState<DeletionLog[]>([]);
  const [settings, setSettings] = useState<AppSettingsDto | null>(null);
  const [libraries, setLibraries] = useState<PlexLibrarySection[]>([]);
  const [plexUsers, setPlexUsersState] = useState<PlexUser[] | null>(null);
  // Counts changes made after a reload started (a toggle, a PIN, a manual refresh); the older answer is then dropped.
  const plexUsersVersion = useRef(0);
  const setPlexUsers = useCallback<AppValue['setPlexUsers']>((update) => {
    plexUsersVersion.current += 1;
    setPlexUsersState(update);
  }, []);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatal, setFatal] = useState<ApiError | null>(null);
  const [selectedIds, setSelected] = useState<Set<number>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // True once a load succeeded; until then a failure counts as "first load" and gets a full-page status screen.
  const loadedOnce = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;
  const langRef = useRef(lang);
  langRef.current = lang;

  const reload = useCallback(async () => {
    try {
      // Version info first and on its own, so even a failing load can name the version.
      api.meta().then((m) => {
        setBuildInfo(m);
        setMeta(m);
      }).catch(() => undefined);
      const [d, c, w, l, s] = await Promise.all([
        api.dashboard(),
        api.candidates(),
        api.whitelist(),
        api.logs(),
        // Settings, Plex users and libraries are admin-only on the server; viewers get the rest.
        isAdmin ? api.settings() : Promise.resolve(null),
      ]);
      setStats(d);
      setCandidates(c);
      setWhitelist(w);
      setLogs(l);
      setSettings(s);
      setFatal(null);
      loadedOnce.current = true;
      // Drop selections of candidates that are gone.
      setSelected((prev) => {
        const alive = new Set(c.map((x) => x.id));
        const next = new Set([...prev].filter((id) => alive.has(id)));
        return next.size === prev.size ? prev : next;
      });
      if (isAdmin) {
        api.updates().then(setUpdateInfo).catch(() => undefined);
        const startedAt = plexUsersVersion.current;
        api
          .plexUsers()
          .then((list) => {
            if (plexUsersVersion.current === startedAt) setPlexUsersState(list);
          })
          .catch(() => undefined);
        if (d.plexConfigured) api.libraries().then(setLibraries).catch(() => setLibraries([]));
      }
    } catch (err) {
      if (!loadedOnce.current && err instanceof ApiError && FATAL_STATUSES.includes(err.status)) setFatal(err);
      else notify.error(tRef.current.errors.loadFailed, err);
    } finally {
      setLoading(false);
    }
  }, [notify, isAdmin]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const retry = useCallback(() => {
    setFatal(null);
    setLoading(true);
    loadedOnce.current = false;
    void reload();
  }, [reload]);

  // While the server reports a running operation, follow it so buttons enable again by themselves.
  const serverBusy = stats?.busyOperation ?? null;
  useEffect(() => {
    if (!serverBusy) return;
    const id = window.setInterval(() => {
      api.dashboard().then(setStats).catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(id);
  }, [serverBusy]);

  // When an operation this client did not start (scheduled scan, auto-delete, another admin) ends, the lists changed too.
  const wasBusy = useRef<BusyOperation>(null);
  useEffect(() => {
    const before = wasBusy.current;
    wasBusy.current = serverBusy;
    if (before && !serverBusy && !scanning && !deleting) void reload();
  }, [serverBusy, scanning, deleting, reload]);

  const busy: BusyOperation = scanning ? 'scan' : deleting ? 'deletion' : serverBusy;

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      const s = await api.scan();
      await reload();
      const size = formatBytes(s.totalBytes);
      if (s.warnings.length > 0) {
        const headline = fill(tRef.current.dashboard.scanDoneWarnings, { n: s.warnings.length, count: s.candidateCount, size });
        const warningTexts = s.warnings.map((w) => renderNotice(w, langRef.current, tRef.current));
        const text = [headline, ...warningTexts.map((w) => `- ${w}`)].join('\n');
        notify.warn(
          headline,
          text,
          <ul className="list-disc pl-5 space-y-1">
            {warningTexts.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>,
          true,
        );
      } else {
        notify.ok(fill(tRef.current.dashboard.scanDone, { count: s.candidateCount, size, users: s.usersConsidered }));
      }
      if (s.webhookError) {
        // The rendered text in the UI language; the German original stays in the technical details.
        const webhookText = s.webhookErrorNotice ? renderNotice(s.webhookErrorNotice, langRef.current, tRef.current) : s.webhookError;
        notify.error(fill(tRef.current.dashboard.scanWebhookFailed, { error: webhookText }), new Error(webhookText));
      }
      if (s.candidateCount > 0 && parseRoute(new URLSearchParams(window.location.search)).page === 'dashboard') goTo('candidates');
    } catch (err) {
      notify.error(tRef.current.errors.scanFailed, err);
      void reload();
    } finally {
      setScanning(false);
    }
  }, [notify, reload]);

  // deleteSelected is declared after scan, but the notice's button may run later: read the latest scan through a ref.
  const scanRef = useRef<() => Promise<void>>(async () => undefined);
  scanRef.current = scan;

  const deleteSelected = useCallback(async () => {
    if (selectedIds.size === 0 || !stats) return;
    const chosen = candidates.filter((c) => selectedIds.has(c.id));
    const totalSize = chosen.reduce((acc, c) => acc + c.fileSizeBytes, 0);
    const tt = tRef.current.candidates;
    const dry = stats.dryRun;
    const template = dry ? tt.confirmDeleteDryRun : stats.deletionMethod === 'plex' ? tt.confirmDeleteLivePlex : tt.confirmDeleteLiveFiles;
    const ok = await confirm({
      title: tt.confirmDeleteTitle,
      message: fill(template, { count: chosen.length, size: formatBytes(totalSize) }),
      confirmLabel: dry ? tt.confirmDryRunAction : tt.confirmDeleteAction,
      cancelLabel: tt.cancel,
      destructive: !dry,
    });
    if (!ok) return;

    setDeleting(true);
    try {
      const res = await api.deleteCandidates(chosen.map((c) => c.id));
      setSelected(new Set());
      await reload();
      const summary = fill(res.wasDryRun ? tt.deleteDoneDry : tt.deleteDoneLive, { count: res.succeededCount, size: formatBytes(res.freedBytes) });
      if (res.skippedCount > 0 || res.failedCount > 0) {
        const vars = { done: res.succeededCount, skipped: res.skippedCount, failed: res.failedCount };
        const headline = fill(res.skippedCount > 0 && res.failedCount > 0 ? tt.resultBothHeadline : res.failedCount > 0 ? tt.resultFailedHeadline : tt.resultSkippedHeadline, vars);
        const lines = [
          summary,
          ...(res.skipped.length ? [tt.resultSkippedTitle, ...res.skipped.map((i) => `- ${i.title}: ${renderNotice(i, langRef.current, tRef.current)} (${i.code})`)] : []),
          ...(res.errors.length ? [tt.resultFailedTitle, ...res.errors.map((i) => `- ${i.title}: ${renderNotice(i, langRef.current, tRef.current)} (${i.code})`)] : []),
        ];
        notify.warn(headline, lines.join('\n'), <DeleteResultBody result={res} summary={summary} />, true);
      } else {
        notify.ok(summary);
      }
    } catch (err) {
      // The Plex accounts are not known yet (e.g. right after an update): offer the scan right in the notice.
      const needsScan = err instanceof ApiError && err.code === 'scan_required';
      notify.error(tRef.current.errors.deleteFailed, err, needsScan ? { label: tRef.current.dashboard.scanNow, onClick: () => void scanRef.current() } : undefined);
      void reload();
    } finally {
      setDeleting(false);
    }
  }, [selectedIds, stats, candidates, confirm, notify, reload]);

  const keep = useCallback(
    async (candidate: MediaCandidate) => {
      try {
        await api.keep(candidate.id, 'Web UI');
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(candidate.id);
          return next;
        });
        await reload();
        notify.ok(fill(tRef.current.candidates.keepDone, { title: candidate.title }));
      } catch (err) {
        notify.error(tRef.current.errors.keepFailed, err);
      }
    },
    [notify, reload],
  );

  const removeWhitelist = useCallback(
    async (entry: WhitelistEntry) => {
      const tw = tRef.current.whitelist;
      const ok = await confirm({
        title: tw.confirmRemoveTitle,
        message: fill(tw.confirmRemoveMsg, { title: entry.title }),
        confirmLabel: tw.remove,
        cancelLabel: tRef.current.candidates.cancel,
        destructive: true,
      });
      if (!ok) return;
      try {
        await api.removeWhitelist(entry.id);
        await reload();
      } catch (err) {
        notify.error(tRef.current.errors.removeProtectionFailed, err);
      }
    },
    [confirm, notify, reload],
  );

  const value = useMemo<AppValue>(
    () => ({
      meta,
      stats,
      candidates,
      whitelist,
      logs,
      settings,
      libraries,
      plexUsers,
      setPlexUsers,
      updateInfo,
      setUpdateInfo,
      loading,
      fatal,
      retry,
      reload,
      busy,
      selectedIds,
      setSelectedIds: (update) => setSelected(update),
      scanning,
      deleting,
      scan,
      deleteSelected,
      keep,
      removeWhitelist,
      confirm,
    }),
    [meta, stats, candidates, whitelist, logs, settings, libraries, plexUsers, updateInfo, loading, fatal, retry, reload, busy, selectedIds, scanning, deleting, scan, deleteSelected, keep, removeWhitelist, confirm],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      {dialog}
    </AppContext.Provider>
  );
}

export function useApp(): AppValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
