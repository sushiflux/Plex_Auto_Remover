import { apiFetch, postJson, putJson, deleteReq } from './client';
import type {
  AccountInfo,
  ActivityPage,
  AdminUser,
  AuthStatus,
  AuthUser,
  Role,
  Theme,
  TwoFactorSetupData,
  Lang,
} from '../types';

export type LoginResult = AuthStatus | { twoFactorRequired: true };

export const authApi = {
  status: () => apiFetch<AuthStatus>('/api/auth/status'),
  setup: (setupCode: string, userName: string, password: string) =>
    postJson<AuthStatus>('/api/auth/setup', { setupCode, userName, password }),
  login: (userName: string, password: string) => postJson<LoginResult>('/api/auth/login', { userName, password }),
  login2fa: (body: { code: string } | { recoveryCode: string }) => postJson<AuthStatus>('/api/auth/login/2fa', body),
  /** `retried = true` keeps the unauthorized handler from calling refresh recursively. */
  refresh: () => apiFetch<AuthStatus>('/api/auth/refresh', { method: 'POST' }, true),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, true),
};

export const accountApi = {
  get: () => apiFetch<AccountInfo>('/api/account'),
  preferences: (body: { language?: Lang | ''; theme?: Theme | '' }) => putJson<AuthUser>('/api/account/preferences', body),
  changePassword: (currentPassword: string, newPassword: string) =>
    postJson<AuthStatus>('/api/account/password', { currentPassword, newPassword }),
  twoFactorSetup: () => apiFetch<TwoFactorSetupData>('/api/account/2fa/setup', { method: 'POST' }),
  twoFactorConfirm: (code: string) => postJson<{ recoveryCodes: string[] }>('/api/account/2fa/confirm', { code }),
  twoFactorDisable: (password: string, code: string) => postJson<AuthStatus>('/api/account/2fa/disable', { password, code }),
  recoveryCodes: (password: string) => postJson<{ recoveryCodes: string[] }>('/api/account/2fa/recovery-codes', { password }),
};

export interface ActivityQuery {
  from?: string;
  to?: string;
  userName?: string;
  /** `system` selects only the scheduler's entries; any other value is rejected by the server. */
  actor?: 'system';
  action?: string;
  page?: number;
  pageSize?: number;
}

export const adminApi = {
  users: () => apiFetch<AdminUser[]>('/api/admin/users'),
  createUser: (userName: string, role: Role, initialPassword: string) =>
    postJson<AdminUser>('/api/admin/users', { userName, role, initialPassword }),
  updateUser: (id: number, body: { role?: Role; disabled?: boolean }) => putJson<AdminUser>(`/api/admin/users/${id}`, body),
  reset2fa: (id: number) => apiFetch<AdminUser>(`/api/admin/users/${id}/reset-2fa`, { method: 'POST' }),
  resetPassword: (id: number, newPassword: string) => postJson<AdminUser>(`/api/admin/users/${id}/reset-password`, { newPassword }),
  deleteUser: (id: number) => deleteReq<{ ok: boolean }>(`/api/admin/users/${id}`),
  security: () => apiFetch<{ enforce2Fa: boolean }>('/api/admin/security'),
  setSecurity: (enforce2Fa: boolean) => putJson<{ enforce2Fa: boolean; affectedUsers: number }>('/api/admin/security', { enforce2Fa }),
  activity: (q: ActivityQuery) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    return apiFetch<ActivityPage>(`/api/admin/activity?${p.toString()}`);
  },
};
