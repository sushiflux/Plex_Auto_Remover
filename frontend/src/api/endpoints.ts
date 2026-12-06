import { apiFetch, deleteReq, postJson, putJson } from './client';
import type {
  AppMeta,
  AppSettingsDto,
  DashboardStats,
  DeleteResult,
  DeletionLog,
  MediaCandidate,
  PlexLibrarySection,
  PlexUser,
  ScanSummary,
  TestPlexResult,
  UpdateCheckResult,
  WhitelistEntry,
} from '../types';

/** Body of PUT /api/settings (see backend/API.md). Secrets are only sent when the user typed one. */
export interface SettingsUpdate {
  plexUrl: string;
  plexToken?: string;
  inactivityDays: number;
  scanIntervalDays: number;
  dryRun: boolean;
  autoDeleteOnScan: boolean;
  deleteEmptyFolders: boolean;
  discordWebhookUrl?: string;
  clearDiscordWebhook?: boolean;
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

export const api = {
  meta: () => apiFetch<AppMeta>('/api/meta'),
  dashboard: () => apiFetch<DashboardStats>('/api/dashboard'),
  candidates: () => apiFetch<MediaCandidate[]>('/api/candidates'),
  whitelist: () => apiFetch<WhitelistEntry[]>('/api/whitelist'),
  logs: () => apiFetch<DeletionLog[]>('/api/logs'),
  settings: () => apiFetch<AppSettingsDto>('/api/settings'),
  libraries: () => apiFetch<PlexLibrarySection[]>('/api/settings/libraries'),
  updates: (force = false) => apiFetch<UpdateCheckResult>(force ? '/api/updates?force=true' : '/api/updates'),
  saveSettings: (body: SettingsUpdate) => putJson<{ ok: boolean; nextScanAt: string | null }>('/api/settings', body),
  testPlex: (plexUrl: string, plexToken: string) =>
    postJson<TestPlexResult>('/api/settings/test-plex', { plexUrl, plexToken }),
  testWebhook: (discordWebhookUrl: string) =>
    postJson<{ ok: boolean }>('/api/settings/test-webhook', { discordWebhookUrl }),
  scan: () => postJson<ScanSummary>('/api/scan', { sendNotification: false }),
  deleteCandidates: (candidateIds: number[]) =>
    postJson<DeleteResult>('/api/candidates/delete', { candidateIds, dryRunOverride: null }),
  keep: (id: number, reason: string) => postJson<{ ok: boolean }>(`/api/candidates/${id}/keep`, { reason }),
  removeWhitelist: (id: number) => deleteReq<{ ok: boolean }>(`/api/whitelist/${id}`),
  plexUsers: () => apiFetch<PlexUser[]>('/api/plex-users'),
  refreshPlexUsers: () => postJson<PlexUser[]>('/api/plex-users/refresh', {}),
  updatePlexUser: (id: number, body: { included?: boolean; pin?: string; clearPin?: boolean }) =>
    putJson<PlexUser>(`/api/plex-users/${id}`, body),
};
