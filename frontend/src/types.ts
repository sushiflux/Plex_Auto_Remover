export type Lang = 'de' | 'en';
export type Theme = 'light' | 'dark';
export type UpdateChannel = 'release' | 'beta' | 'nightly';
export type DeletionMethod = 'plex' | 'filesystem';
export type ProtectionRule = 'any' | 'allSeen';

/**
 * A server text with a stable code (backend/API.md, "Notices"). `code` is null for texts stored before codes existed.
 * `message` is German and already contains the cause; `params` always exists and holds strings only.
 */
export interface Notice {
  code: string | null;
  message: string;
  params: Record<string, string>;
  cause?: Notice;
}

export interface UpdateCheckResult {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string | null;
  latestChannel: UpdateChannel;
  selectedChannel: UpdateChannel;
  dockerTag: string;
  releaseUrl: string | null;
  checkedAt: string;
  error: string | null;
  errorNotice?: Notice | null;
}

export interface AppMeta {
  productName: string;
  version: string;
  displayVersion: string;
  channelSymbol: string;
}

export type BusyOperation = 'scan' | 'deletion' | 'accountRefresh' | null;

export interface DashboardStats {
  plexConfigured: boolean;
  dryRun: boolean;
  inactivityDays: number;
  scanIntervalDays: number;
  lastScanAt: string | null;
  nextScanAt: string | null;
  pendingCount: number;
  pendingBytes: number;
  deletedCount: number;
  freedBytes: number;
  whitelistCount: number;
  deletionMethod: DeletionMethod;
  busyOperation: BusyOperation;
}

export interface UserActivity {
  accountId: number;
  name: string;
  lastViewedAt: string | null;
  viewCount: number;
  inProgress: boolean;
  source: 'history' | 'state';
}

export interface MediaCandidate {
  id: number;
  plexRatingKey: string;
  plexGuid: string | null;
  librarySectionId: string;
  libraryTitle: string;
  mediaType: 'movie' | 'show';
  title: string;
  year: number | null;
  filePath: string;
  mappedLocalPath: string;
  fileSizeBytes: number;
  addedAt: string;
  lastViewedAt: string | null;
  viewCount: number;
  daysSinceTouched: number;
  status: string;
  thumbPath: string | null;
  thumbUrl: string | null;
  detectedAt: string;
  userActivity: UserActivity[];
  warnings: Notice[];
}

export interface WhitelistEntry {
  id: number;
  plexRatingKey: string;
  plexGuid: string | null;
  title: string;
  mediaType: string;
  reason: string;
  /** Set when the reason is the default text; null for a reason the user typed. */
  reasonNotice?: Notice | null;
  createdAt: string;
}

export type LogOutcome = 'deleted' | 'dryRun' | 'failed' | 'skipped';

export interface DeletionLog {
  id: number;
  plexRatingKey: string;
  title: string;
  mediaType: string;
  filePath: string;
  fileSizeBytes: number;
  wasDryRun: boolean;
  succeeded: boolean;
  errorMessage: string | null;
  executedAt: string;
  outcome: LogOutcome;
  method: DeletionMethod;
  reason: string | null;
  /** The skip or failure as a notice; null for deleted/dry-run rows and rows from before params existed. */
  notice?: Notice | null;
}

export interface PathMappingRule {
  plexPrefix: string;
  localPrefix: string;
}

export interface PlexLibrarySection {
  key: string;
  title: string;
  type: string;
}

/** Settings as the server returns them; secrets only appear as booleans. */
export interface AppSettingsDto {
  plexUrl: string;
  hasPlexToken: boolean;
  inactivityDays: number;
  scanIntervalDays: number;
  dryRun: boolean;
  autoDeleteOnScan: boolean;
  deleteEmptyFolders: boolean;
  discordWebhookConfigured: boolean;
  appPublicUrl: string;
  pathMappings: PathMappingRule[];
  excludedLibraries: string[];
  updateChannel: UpdateChannel;
  lastScanAt: string | null;
  nextScanAt: string | null;
  deletionMethod: DeletionMethod;
  protectionRule: ProtectionRule;
  protectInProgress: boolean;
  perUserStateEnabled: boolean;
  watchlistProtection: boolean;
  notificationLanguage: Lang;
}

export interface TestPlexResult {
  success: boolean;
  serverName: string | null;
  version: string | null;
  platform: string | null;
  machineIdentifier: string | null;
  allowMediaDeletion: boolean;
}

export type PlexUserKind = 'owner' | 'home' | 'shared' | 'unknown';
export type PlexUserStateStatus = 'ok' | 'error' | 'notChecked' | 'pinRequired' | 'disabled';

export interface PlexUser {
  accountId: number;
  name: string;
  kind: PlexUserKind;
  included: boolean;
  hidden: boolean;
  lastActivityAt: string | null;
  viewCount: number;
  stateStatus: PlexUserStateStatus;
  stateError: string | null;
  stateNotice?: Notice | null;
  hasPin: boolean;
  pinProtected: boolean;
}

export interface ScanSummary {
  candidateCount: number;
  totalBytes: number;
  scannedAt: string;
  webhookSent: boolean;
  webhookError: string | null;
  webhookErrorNotice?: Notice | null;
  usersConsidered: number;
  warnings: Notice[];
}

/** A skipped or failed item: a notice plus which candidate it is about. */
export interface DeleteItemResult extends Notice {
  candidateId: number;
  title: string;
  code: string;
}

export interface DeleteResult {
  succeededCount: number;
  failedCount: number;
  skippedCount: number;
  freedBytes: number;
  wasDryRun: boolean;
  errors: DeleteItemResult[];
  skipped: DeleteItemResult[];
}

// ---------- sign-in and user management ----------

export type Role = 'admin' | 'viewer';

export interface AuthUser {
  id: number;
  userName: string;
  role: Role;
  twoFactorEnabled: boolean;
  mustSetup2Fa: boolean;
  mustChangePassword: boolean;
  preferredLanguage: Lang | null;
  preferredTheme: Theme | null;
}

export interface PasswordRules {
  minLength: number;
  maxLength: number;
  requireLetter: boolean;
  requireDigit: boolean;
  notEqualUserName: boolean;
}

export interface UserNameRules {
  minLength: number;
  maxLength: number;
  pattern: string;
  caseInsensitiveUnique: boolean;
  /** Names no account may have, compared ignoring case (e.g. "system", the scheduler in the activity log). */
  reserved?: string[];
}

export interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
  twoFactorRequired: boolean;
  user: AuthUser | null;
  passwordRules: PasswordRules;
  userNameRules: UserNameRules;
}

export interface AccountInfo extends AuthUser {
  /** Instance-wide 2FA enforcement; the reason disabling is locked, for every role. */
  enforce2Fa?: boolean;
  recoveryCodesRemaining: number;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface TwoFactorSetupData {
  secret: string;
  otpauthUri: string;
  issuer: string;
  digits: number;
  period: number;
  algorithm: string;
}

export interface AdminUser {
  id: number;
  userName: string;
  role: Role;
  disabled: boolean;
  twoFactorEnabled: boolean;
  mustSetup2Fa: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface ActivityEntry {
  id: number;
  at: string;
  userId: number | null;
  userName: string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
}

export interface ActivityPage {
  items: ActivityEntry[];
  total: number;
  page: number;
  pageSize: number;
}
