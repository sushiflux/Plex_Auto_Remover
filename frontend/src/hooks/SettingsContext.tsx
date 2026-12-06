import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type SettingsUpdate } from '../api/endpoints';
import { ApiError } from '../api/client';
import { LIMITS, makeRules, mappingRowErrors, type Rules } from '../lib/rules';
import { useApp } from './AppContext';
import { useNotices } from './useNotices';
import { useLang } from './usePrefs';
import { fill } from '../lib/format';
import type { AppSettingsDto } from '../types';

/** Editable form model. Numbers stay strings while typing so every keystroke can be validated. */
export interface SettingsDraft {
  plexUrl: string;
  plexToken: string;
  inactivityDays: string;
  scanIntervalDays: string;
  dryRun: boolean;
  autoDeleteOnScan: boolean;
  deleteEmptyFolders: boolean;
  discordWebhookUrl: string;
  clearDiscordWebhook: boolean;
  appPublicUrl: string;
  pathMappings: AppSettingsDto['pathMappings'];
  excludedLibraries: string[];
  updateChannel: AppSettingsDto['updateChannel'];
  deletionMethod: AppSettingsDto['deletionMethod'];
  protectionRule: AppSettingsDto['protectionRule'];
  protectInProgress: boolean;
  perUserStateEnabled: boolean;
  watchlistProtection: boolean;
  notificationLanguage: AppSettingsDto['notificationLanguage'];
}

export function draftFromDto(s: AppSettingsDto): SettingsDraft {
  return {
    plexUrl: s.plexUrl ?? '',
    plexToken: '',
    inactivityDays: String(s.inactivityDays),
    scanIntervalDays: String(s.scanIntervalDays),
    dryRun: s.dryRun,
    autoDeleteOnScan: s.autoDeleteOnScan,
    deleteEmptyFolders: s.deleteEmptyFolders,
    discordWebhookUrl: '',
    clearDiscordWebhook: false,
    appPublicUrl: s.appPublicUrl ?? '',
    pathMappings: s.pathMappings.map((r) => ({ ...r })),
    excludedLibraries: [...s.excludedLibraries],
    updateChannel: s.updateChannel,
    deletionMethod: s.deletionMethod,
    protectionRule: s.protectionRule,
    protectInProgress: s.protectInProgress,
    perUserStateEnabled: s.perUserStateEnabled,
    watchlistProtection: s.watchlistProtection,
    notificationLanguage: s.notificationLanguage,
  };
}

const SERVER_FIELD: Record<string, string> = {
  invalid_inactivity_days: 'inactivityDays',
  invalid_scan_interval: 'scanIntervalDays',
  invalid_plex_url: 'plexUrl',
  invalid_plex_token: 'plexToken',
  // The Plex address (scheme, host or port) changed without a new token.
  plex_token_required: 'plexToken',
  invalid_public_url: 'appPublicUrl',
  invalid_discord_webhook: 'discordWebhookUrl',
  invalid_path_mapping: 'paths',
};

/** Draft key the server answer belongs to: the answer's own `field` first, then the code table. */
export function serverFieldOf(err: ApiError): string | undefined {
  const field = err.field === 'pathMappings' ? 'paths' : err.field;
  return field ?? SERVER_FIELD[err.code];
}

/** Which error keys a patch of draft fields invalidates. */
function fieldsOfPatch(patch: Partial<SettingsDraft>): string[] {
  return Object.keys(patch).map((k) => (k === 'pathMappings' ? 'paths' : k));
}

interface SettingsValue {
  draft: SettingsDraft;
  update: (patch: Partial<SettingsDraft>) => void;
  /** Rule messages by field key: plexUrl, plexToken, inactivityDays, scanIntervalDays, appPublicUrl, discordWebhookUrl, path:<i>:plex|local, paths. */
  errors: Record<string, string>;
  /** Server answers about a field (cleared when the field is edited). */
  serverErrors: Record<string, string>;
  /** Shows a server answer at a field (e.g. from the connection test); editing the field clears it again. */
  setServerError: (field: string, message: string) => void;
  rules: Rules;
  submitted: boolean;
  dirty: boolean;
  saving: boolean;
  save: () => Promise<boolean>;
  /** Server flag from the loaded settings, for secrets that are never sent back. */
  hasPlexToken: boolean;
  discordConfigured: boolean;
}

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { t } = useLang();
  const { settings, reload } = useApp();
  const notify = useNotices();
  const [baseline, setBaseline] = useState<AppSettingsDto | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const rules = useMemo(() => makeRules(t), [t]);

  const baselineDraft = useMemo(() => (baseline ? draftFromDto(baseline) : null), [baseline]);
  const dirty = draft !== null && baselineDraft !== null && JSON.stringify(draft) !== JSON.stringify(baselineDraft);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  // Take over settings from the server when nothing is being edited (first load, reloads after a scan).
  useEffect(() => {
    if (!settings) return;
    if (draft === null || !dirtyRef.current) {
      setBaseline(settings);
      setDraft(draftFromDto(settings));
    } else {
      setBaseline(settings);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const update = useCallback((patch: Partial<SettingsDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    const touched = fieldsOfPatch(patch);
    setServerErrors((prev) => {
      if (!touched.some((k) => k in prev)) return prev;
      const next = { ...prev };
      for (const k of touched) delete next[k];
      return next;
    });
  }, []);

  const setServerError = useCallback((field: string, message: string) => {
    setServerErrors((prev) => ({ ...prev, [field]: message }));
  }, []);

  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    if (!draft) return out;
    const add = (key: string, msg: string) => {
      if (msg) out[key] = msg;
    };
    add('plexUrl', rules.plexUrl(draft.plexUrl));
    add('plexToken', rules.plexToken(draft.plexToken));
    add('inactivityDays', rules.integerRange(LIMITS.inactivityDays.min, LIMITS.inactivityDays.max)(draft.inactivityDays));
    add('scanIntervalDays', rules.integerRange(LIMITS.scanIntervalDays.min, LIMITS.scanIntervalDays.max)(draft.scanIntervalDays));
    add('appPublicUrl', rules.publicUrl(draft.appPublicUrl));
    if (!draft.clearDiscordWebhook) add('discordWebhookUrl', rules.webhook(draft.discordWebhookUrl));
    draft.pathMappings.forEach((rule, i) => {
      const row = mappingRowErrors(rule, rules, t);
      add(`path:${i}:plex`, row.plex);
      add(`path:${i}:local`, row.local);
    });
    if (draft.pathMappings.length > LIMITS.mappingMax) add('paths', t.paths.tooMany);
    return out;
  }, [draft, rules, t]);

  const save = useCallback(async (): Promise<boolean> => {
    if (!draft) return false;
    if (Object.keys(errors).length > 0) {
      setSubmitted(true);
      notify.warn(t.admin.fixErrors, t.admin.fixErrors);
      // Move focus to the first invalid field so the problem is on screen.
      window.setTimeout(() => document.querySelector<HTMLElement>('[data-invalid] input')?.focus(), 0);
      return false;
    }
    setSaving(true);
    const body: SettingsUpdate = {
      plexUrl: draft.plexUrl.trim(),
      plexToken: draft.plexToken.trim() || undefined,
      inactivityDays: Number(draft.inactivityDays),
      scanIntervalDays: Number(draft.scanIntervalDays),
      dryRun: draft.dryRun,
      autoDeleteOnScan: draft.autoDeleteOnScan,
      deleteEmptyFolders: draft.deleteEmptyFolders,
      discordWebhookUrl: draft.clearDiscordWebhook ? undefined : draft.discordWebhookUrl.trim() || undefined,
      clearDiscordWebhook: draft.clearDiscordWebhook || undefined,
      appPublicUrl: draft.appPublicUrl.trim(),
      pathMappings: draft.pathMappings,
      excludedLibraries: draft.excludedLibraries,
      updateChannel: draft.updateChannel,
      deletionMethod: draft.deletionMethod,
      protectionRule: draft.protectionRule,
      protectInProgress: draft.protectInProgress,
      perUserStateEnabled: draft.perUserStateEnabled,
      watchlistProtection: draft.watchlistProtection,
      notificationLanguage: draft.notificationLanguage,
    };
    try {
      await api.saveSettings(body);
      // Stay exactly where the user is: only the data underneath is refreshed.
      const fresh = await api.settings();
      setBaseline(fresh);
      setDraft(draftFromDto(fresh));
      setSubmitted(false);
      setServerErrors({});
      notify.ok(t.admin.saved);
      void reload();
      return true;
    } catch (err) {
      // The server names the field itself; the code table only covers older answers without `field`.
      const field = err instanceof ApiError ? serverFieldOf(err) : undefined;
      if (err instanceof ApiError && field) {
        // A path mapping error names the row it is about (index counts from 0).
        const row = field === 'paths' && err.params.index !== undefined ? `${fill(t.paths.rule, { n: Number(err.params.index) + 1 })}: ` : '';
        setServerErrors((prev) => ({ ...prev, [field]: row + err.displayMessage }));
      }
      notify.error(t.admin.saveFailed, err);
      return false;
    } finally {
      setSaving(false);
    }
  }, [draft, errors, notify, reload, t]);

  const value: SettingsValue | null = !draft
    ? null
    : {
        draft,
        update,
        errors,
        serverErrors,
        setServerError,
        rules,
        submitted,
        dirty,
        saving,
        save,
        hasPlexToken: baseline?.hasPlexToken ?? false,
        discordConfigured: baseline?.discordWebhookConfigured ?? false,
      };
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

/** True once the settings were loaded and the form model exists. */
export function useSettingsReady(): boolean {
  return useContext(SettingsContext) !== null;
}

/** Only call below a component that checked useSettingsReady(). */
export function useSettings(): SettingsValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings used before the settings were loaded');
  return ctx;
}
