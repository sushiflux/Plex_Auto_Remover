import { getActiveLang, tr, type Strings } from '../i18n';
import type { Lang, Notice } from '../types';
import { settingLabels } from './settingLabels';

export type { Notice };

interface Entry {
  code: string;
  /** Fixed param that selects this text among several entries of the same code. */
  variant?: [key: string, value: string];
  /** English template; {param}, {cause} (rendered cause) and {causeTrim} (cause without its final full stop). */
  en: string;
}

const E = (code: string, en: string, variant?: [string, string]): Entry => ({ code, en, variant });

const ITEM_CHANGED_TAIL = 'Not deleted; please scan again.';
const STATE_TAIL = 'Not deleted so that a started play is not overlooked; please try again later.';

/**
 * English texts of every code in the API table. German is never rendered from here: the server's own `message` is
 * the German text (it equals the German template filled with the same params), so nothing can drift apart.
 */
const CATALOG: Entry[] = [
  E('plex_unreachable', 'Plex server at {origin} cannot be reached ({action}). Is the server running and is the URL correct?', ['kind', 'unreachable']),
  E('plex_unreachable', 'Plex server at {origin} did not answer in time ({action}).', ['kind', 'timeout']),
  E('plex_unreachable', 'Plex answered with HTTP {httpStatus} ({action}).', ['kind', 'httpError']),
  E('plex_unreachable', 'Plex returned an unexpected answer ({action}).', ['kind', 'badResponse']),
  E('plex_unauthorized', 'Plex rejects the token (HTTP {httpStatus}, {action}). Please enter the token of the server owner.'),
  E('plex_history_unavailable', '{cause} Without the history it is not possible to tell what other users have watched; the operation was aborted.'),
  E('plex_accounts_unavailable', '{cause}'),
  E('plex_delete_failed', '{cause}'),
  E('plex_tv_unreachable', 'plex.tv cannot be reached ({action}).'),
  E('plex_tv_timeout', 'plex.tv did not answer in time ({action}).'),
  E('plex_tv_unauthorized', 'plex.tv rejects the sign-in (HTTP {httpStatus}, {action}).'),
  E('plex_tv_http_error', 'plex.tv answered with HTTP {httpStatus} ({action}).'),
  E('plex_tv_bad_response', 'plex.tv returned an unexpected answer ({action}).'),
  E('plex_tv_empty_response', 'plex.tv returned an empty answer ({action}).'),
  E('plex_tv_no_switch_token', 'plex.tv returned no token when switching users.'),
  E('plex_tv_watchlist_error', 'plex.tv reports an error while reading the watchlist.'),
  E('plex_tv_invalid_machine_id', 'The server ID (machineIdentifier) is invalid.'),
  E('stored_pin_unreadable', 'The stored PIN can no longer be read; please enter it again.'),
  E('server_id_missing', 'The Plex server reports no server ID (machineIdentifier).'),
  E('plex_user_no_tv_account', 'No matching plex.tv account found; only completed plays from the history are used.'),
  E('plex_shares_unreadable', 'Shares from plex.tv cannot be read: {cause}'),
  E('plex_user_no_share_token', 'plex.tv provides no access token for this user for this server (share removed?).'),
  E('home_pin_required', 'This Home user is protected by a PIN. Please enter the PIN.'),
  E('home_pin_rejected', 'plex.tv rejected the stored PIN. Please check the PIN.'),
  E('home_pin_demanded', 'plex.tv requires a PIN for this Home user.'),
  E('home_no_server_access', 'According to plex.tv this Home user has no access to this server.'),
  E('plex_owner_unresolved', 'The owner account could not be determined via plex.tv: {cause} Account 1 is treated as the owner.'),
  E('plex_tv_users_unavailable', 'The user list from plex.tv cannot be retrieved: {cause} The kind of the accounts (Home/shared) stays unknown.'),
  E('users_history_only', 'For {count} users only completed plays from the Plex history are known; started plays of these users are not visible.'),
  E(
    'users_history_only_enable_setting',
    'For {count} users only completed plays from the Plex history are known; started plays of these users are not visible. It becomes more accurate with “{setting}” under {settingPath}.',
  ),
  E('user_state_unreadable', 'Watch state of “{user}” cannot be read: {cause} Only the history is used.'),
  E('labels_unreadable', 'Labels of some items could not be read; for safety these items were not included.'),
  E('watchlist_no_plex_account', 'Watchlist of “{user}” cannot be checked: no matching plex.tv account.'),
  E('watchlist_private', 'The watchlist of “{user}” is private and is not taken into account.'),
  E('watchlist_unreadable', 'Watchlist of “{user}” cannot be read: {cause} Until it can be read again, all items stay protected.'),
  E('files_not_mapped', '{count} file(s) without a matching path mapping; deleting via the file system would be refused.'),
  E('no_plex_guid', 'No Plex GUID (old metadata agent); watchlist protection cannot recognise this item.'),
  E('keep_label', 'Has the label “keep” or “no-delete” in Plex.'),
  E('whitelisted', 'Is on the protection list.'),
  E('whitelisted', 'Was kept while the deletion was running.', ['situation', 'kept_during_batch']),
  E('watchlist', 'Is on the watchlist of {users}.'),
  E('watchlist_unavailable', 'The watchlists could not be read completely; protected for safety.'),
  E('in_progress', 'Started but not finished by {users}.'),
  E('recently_watched', 'Last watched {days} day(s) ago (threshold {threshold} days).', ['basis', 'viewed']),
  E('recently_watched', 'Only added {days} day(s) ago (threshold {threshold} days).', ['basis', 'added']),
  E('not_seen_by_all', 'Not yet watched by {users}.'),
  E('no_users', 'No user is included; the rule “everyone has watched it” cannot be met.'),
  E('library_excluded', 'The library “{library}” is excluded from the check.', ['situation', 'excluded_in_settings']),
  E('library_excluded', 'The item is now in the library {library}, which is excluded from the check.', ['situation', 'item_moved']),
  E('gone', 'Invalid Plex key.', ['situation', 'invalid_key']),
  E('gone', 'No longer exists in Plex.', ['situation', 'missing']),
  E('gone', 'The show has no episodes left in Plex.', ['situation', 'no_episodes']),
  E(
    'plex_item_changed',
    `The Plex key {ratingKey} no longer points to the same item: now “{nowTitle}” ({nowType}), at scan time “{scanTitle}” ({scanType}). ${ITEM_CHANGED_TAIL}`,
  ),
  E(
    'plex_item_changed',
    `The Plex key {ratingKey} no longer points to the same item: now “{nowTitle}” ({nowType}, GUID {nowGuid}), at scan time “{scanTitle}” ({scanType}, GUID {scanGuid}). ${ITEM_CHANGED_TAIL}`,
    ['guidDiffers', 'true'],
  ),
  E('user_state_unavailable', `The watch state of {users} cannot be read right now. ${STATE_TAIL}`, ['scope', 'batch']),
  E('user_state_unavailable', `The watch state of “{user}” cannot be read right now ({causeTrim}). ${STATE_TAIL}`, ['scope', 'item']),
  E(
    'path_mapping_missing',
    'Deleting via the file system needs at least one path mapping (Plex path → container path). Please add one in the settings or choose the deletion method “Plex”.',
  ),
  E('no_media_files', 'Plex reports no files for this item.'),
  E('path_not_mapped', 'No path mapping matches the Plex path “{plexPath}”. Please check the path mappings.'),
  E('path_outside_mapping', 'The path “{path}” is not inside a mapped folder; deletion refused.'),
  E('file_not_found', 'None of the {count} file(s) was found, e.g. “{path}”. Please check the path mapping.'),
  E('folder_unreadable', 'No permission to read the folder “{folder}” (check PUID/PGID and folder permissions). Nothing deleted.', ['problem', 'permission']),
  E('folder_unreadable', 'The folder “{folder}” could not be read (I/O error). Nothing deleted.', ['problem', 'io']),
  E('file_delete_failed', 'No permission to delete “{file}” (check PUID/PGID and folder permissions).', ['problem', 'permission']),
  E('file_delete_failed', 'File “{file}” could not be deleted (in use or I/O error).', ['problem', 'io']),
  E('discord_webhook_invalid', 'Invalid Discord webhook URL (must start with https://discord.com/api/webhooks/).'),
  E('discord_http_error', 'Discord answered with HTTP {httpStatus}. Is the webhook still valid?'),
  E('discord_timeout', 'Discord did not answer within {seconds} seconds.'),
  E('discord_unreachable', 'Discord cannot be reached (network or DNS error).'),
  E('discord_webhook_failed', '{cause}'),
  E('update_github_http_error', 'GitHub answered with HTTP {httpStatus}; the update check is not possible right now.'),
  E('update_github_timeout', 'GitHub did not answer within {seconds} seconds.'),
  E('update_github_bad_response', 'GitHub returned an unexpected answer.'),
  E('update_github_unreachable', 'GitHub cannot be reached (network or DNS error).'),
  E('manual_protection', 'Protected manually'),
  // Error bodies with params.
  E('invalid_user_name', 'The user name must be {min}–{max} characters long and may only contain letters (A–Z), digits and . _ -'),
  E(
    'user_name_reserved',
    'The user name “{userName}” is reserved: “System” in the activity log stands for the automatic actions (the schedule). Please choose another name.',
  ),
  E('user_name_taken', 'The user name “{userName}” already exists (upper and lower case are not distinguished).'),
  E('password_too_short', 'The password must be at least {min} characters long.'),
  E('password_too_long', 'The password must be at most {max} characters long.'),
  E('account_locked', 'The account is temporarily locked after too many failed attempts. Please try again in {minutes} minute(s).'),
  E('too_many_items', 'At most {max} items can be deleted at once.'),
  E('reason_too_long', 'The reason may be at most {max} characters long.'),
  E('candidate_not_found', 'Candidate #{id} was not found.'),
  E('user_not_found', 'User #{id} was not found.'),
  E('plex_user_not_found', 'Plex account {accountId} is not known. Please refresh the user list first.'),
  E('whitelist_entry_not_found', 'Protection entry #{id} was not found.'),
  E('manual_not_found', 'The manual “{file}” is not included in this installation.'),
  E('request_too_large', 'The request is too large (maximum {maxKb} KB).'),
  E(
    'host_not_allowed',
    'Access via the host name “{host}” is not allowed (protection against DNS rebinding). Add the name to the environment variable {envVar} (several separated by commas), set it as the public app address in the settings, or open the app via its IP address.',
  ),
  E('invalid_inactivity_days', 'The inactivity period must be between {min} and {max} days.'),
  E('invalid_scan_interval', 'The scan interval must be between {min} and {max} days.'),
  E('invalid_plex_url', 'The Plex URL is empty.', ['problem', 'empty']),
  E('invalid_plex_url', 'The Plex URL must start with http:// or https://, e.g. http://192.168.1.10:32400.', ['problem', 'scheme']),
  E('invalid_plex_url', 'The Plex URL must not contain credentials, parameters (?) or an anchor (#).', ['problem', 'parts']),
  E('invalid_path_mapping', 'At most {max} path mappings are allowed.', ['problem', 'too_many']),
  E('invalid_path_mapping', 'A path in the path mappings is too long (at most {max} characters).', ['problem', 'too_long']),
  E('invalid_path_mapping', 'Path mapping “{plexPrefix}” → “{localPrefix}”: both paths must be absolute (e.g. /data/movies → /media/movies).', ['problem', 'not_absolute']),
  E('invalid_path_mapping', 'Path mapping “{plexPrefix}” → “{localPrefix}”: the root directory is not allowed as a local path.', ['problem', 'root_not_allowed']),
];

/** Every code this renderer has an English text for (the codes of the table in backend/API.md). */
export const NOTICE_CODES: readonly string[] = [...new Set(CATALOG.map((e) => e.code))];

/** English labels of the `action` param (what the app was doing when a Plex or plex.tv call failed). */
const ACTIONS_EN: Record<string, string> = {
  test_connection: 'connection test',
  read_libraries: 'reading libraries',
  read_library: 'reading library',
  load_thumbnail: 'loading poster',
  read_library_folders: 'reading library folders (protection of library folders)',
  read_server_settings: 'reading server settings',
  check_user_state_before_delete: 'checking watch state before deleting',
  recheck_item_before_delete: 'rechecking the item before deleting',
  delete_item: 'deleting the item in Plex',
  read_history: 'reading playback history',
  read_accounts: "reading the server's user accounts",
  read_server_id: 'reading the server ID',
  read_user_state: "reading the user's watch state",
  plextv_read_owner: 'querying the owner account at plex.tv',
  plextv_read_users: 'querying the user list at plex.tv',
  plextv_read_shares: 'querying shares at plex.tv',
  plextv_switch_home_user: 'switching Home user at plex.tv',
  plextv_read_user_access: "querying the user's server access at plex.tv",
  plextv_read_owner_watchlist: "querying the owner's watchlist",
  plextv_read_user_watchlist: "querying a user's watchlist",
};

/** The entry for a notice: the variant whose fixed param matches, else the entry without variant. */
function pick(code: string, params: Record<string, string>): Entry | undefined {
  const entries = CATALOG.filter((e) => e.code === code);
  if (entries.length === 0) return undefined;
  const hit = entries.find((e) => e.variant && params[e.variant[0]] === e.variant[1]);
  return hit ?? entries.find((e) => !e.variant);
}

const TYPES_EN: Record<string, string> = { movie: 'movie', show: 'show', unknown: 'unknown' };

/** English text for a notice, or null when the code or a needed param is missing (the caller then shows `message`). */
function renderEnglish(n: Notice, t: Strings): string | null {
  if (!n.code) return null;
  const params = n.params ?? {};
  const entry = pick(n.code, params);
  if (!entry) return null;
  const cause = n.cause ? renderNotice(n.cause, 'en', t) : null;
  let missing = false;
  let text = entry.en.replace(/\{(\w+)\}/g, (_m, key: string) => {
    if (key === 'cause') {
      if (cause === null) missing = true;
      return cause ?? '';
    }
    if (key === 'causeTrim') {
      if (cause === null) missing = true;
      return (cause ?? '').replace(/\.\s*$/, '');
    }
    if (key === 'settingPath') return `${t.nav.admin} → ${t.admin.tabs.rules}`;
    const raw = params[key];
    if (raw === undefined) {
      missing = true;
      return '';
    }
    if (key === 'setting') return settingLabels(t)[raw] ?? raw;
    if (key === 'action') {
      const label = ACTIONS_EN[raw] ?? raw;
      return raw === 'read_library' && params.library ? `${label} “${params.library}”` : label;
    }
    if (key === 'nowType' || key === 'scanType') return TYPES_EN[raw] ?? raw;
    return raw;
  });
  if (missing) return null;
  // The German message lists every failed file; English shows the first and how many failed in total.
  if (n.code === 'file_delete_failed' && Number(params.count) > 1) text += ` (${params.count} files failed in total.)`;
  return text;
}

/**
 * The text of a notice in the UI language. German is the server's own sentence (it already holds the cause). English
 * is rendered from the catalog with the concrete values and the rendered cause; unknown codes, old rows without a
 * code and notices with a missing param fall back to the German `message`, never to nothing.
 */
export function renderNotice(n: Notice, lang: Lang = getActiveLang(), t: Strings = tr()): string {
  if (lang === 'de') return n.message;
  return renderEnglish(n, t) ?? n.message;
}

/** True when the renderer has an own English text for this notice (code, variant and params all present). */
export function hasNoticeText(n: Notice, t: Strings = tr()): boolean {
  return renderEnglish(n, t) !== null;
}

/** Reads a notice from loose JSON (error body, nested cause); null when it does not have the shape. */
export function readNotice(raw: unknown): Notice | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.message !== 'string') return undefined;
  const params: Record<string, string> = {};
  if (r.params && typeof r.params === 'object') {
    for (const [k, v] of Object.entries(r.params as Record<string, unknown>)) params[k] = String(v);
  }
  return { code: typeof r.code === 'string' ? r.code : null, message: r.message, params, cause: readNotice(r.cause) };
}
