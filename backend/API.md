# Plex Auto Remover – API contract

All endpoints live under `/api` and speak JSON (camelCase). Times are ISO 8601 with offset (UTC), sizes are bytes.

## Rules for every request

| Rule | Behaviour |
|---|---|
| CSRF header | Every `/api` request that is not `GET`/`HEAD` must send `X-Requested-With: PlexAutoRemover` (exact value). Missing or different → `403 csrf_header_missing`. |
| Host header | Allowed: IP literals, `localhost`, single-label names (`tower`), names ending in `.local`, `.lan`, `.home.arpa`, `.internal`, `.localhost`, the host of `appPublicUrl`, and every entry of the environment variable `ALLOWED_HOSTS` (comma-separated, `*.example.com` allowed). Otherwise → `400 host_not_allowed`. |
| Rate limit | 300 requests per minute per client IP (IPv6 grouped by /64). Poster requests (`/api/candidates/{id}/thumb`) have their own bucket of 1200/min. `/api/health` is exempt. Exceeded → `429 rate_limited` with a `Retry-After` header. |
| Body size | Max 64 KB. Larger → `413 request_too_large`. |
| Bad JSON / wrong type | `400 invalid_request`; wrong content type → `415 unsupported_media_type`. |
| Unknown `/api` route | `404 not_found` (JSON, never `index.html`). |
| Sign-in | Everything except the public endpoints needs a session (see "Sign-in and user management"). No session or expired access cookie → `401 not_authenticated`; signed in but not allowed → `403 forbidden`; pending obligation → `403 password_change_required` / `403 two_factor_setup_required`. |
| Sign-in rate limit | `setup`, `login`, `login/2fa`: additionally 10 per minute per client IP (IPv6 /64); password and 2FA checks 5 per minute per user name **and client network** (IPv4 address, IPv6 /64), plus 30 per minute per user name over all networks together. Exceeded → `429 rate_limited` with `Retry-After`. |

### Error body

Every error, including unexpected ones, has this shape. `message` is German and can be shown as is; `code` is stable
English for program logic. `errorId` appears on `500` (and is also in the server log). `details` ("Technische Details":
raw exception type and text, no stack trace) is only filled for signed-in **admins** and omitted otherwise. `field`
(optional) names the request field the error belongs to (camelCase, e.g. `plexToken`), so the UI can show it there; all
fields are listed in "Request field of validation errors" below. `params` and `cause` (optional) carry the concrete values
and the failure behind the error for the codes listed in "Notices" below, so the UI can render the error in its own language.

```json
{ "code": "plex_unreachable", "message": "Plex-Server unter http://192.168.1.10:32400 nicht erreichbar (Verbindungstest). Läuft der Server und stimmt die URL?" }
```

```json
{ "code": "password_too_short", "message": "Das Passwort muss mindestens 10 Zeichen lang sein.", "field": "password", "params": { "min": "10" } }
```

```json
{ "code": "internal_error", "message": "Interner Fehler. Fehler-ID: 7f3c2a91", "errorId": "7f3c2a91" }
```

**Breaking change for the frontend:** the former field `error` is now `message`.

### Busy lock (409)

Only one scan, deletion or user refresh runs at a time.

| Code | When |
|---|---|
| `scan_running` | A scan (or Plex user refresh) is already running. |
| `deletion_running` | A deletion is running (also returned to a scan request during a deletion). |

`GET /api/dashboard` → `busyOperation` (`"scan"`, `"deletion"`, `"accountRefresh"` or `null`) lets the UI disable buttons.

---

## System

`GET /api/meta` → `{ "productName": "Plex Auto Remover", "version": "2026.11.3", "displayVersion": "v2026.11.3 (</>)", "channelSymbol": "</>" }`

`GET /api/version` → same without `productName`. `GET /api/health` → `{ "status": "ok", "version": "2026.11.3" }`.

`GET /api/updates?force=true` → unchanged from v2026.11.2. `GET /api/manual/{de|en}?download=true` → PDF, or `404 manual_not_found`.

## Dashboard

`GET /api/dashboard`

```json
{
  "plexConfigured": true, "dryRun": true, "inactivityDays": 180, "scanIntervalDays": 7,
  "lastScanAt": "2026-11-20T03:00:00+00:00", "nextScanAt": "2026-11-27T03:00:00+00:00",
  "pendingCount": 12, "pendingBytes": 184500000000, "deletedCount": 40, "freedBytes": 512000000000,
  "whitelistCount": 3, "deletionMethod": "plex", "busyOperation": null
}
```

`deletedCount`/`freedBytes` count only real deletions (`outcome = "deleted"`), not dry runs.

## Settings

`GET /api/settings`

```json
{
  "plexUrl": "http://192.168.1.10:32400",
  "hasPlexToken": true,
  "inactivityDays": 180,
  "scanIntervalDays": 7,
  "dryRun": true,
  "autoDeleteOnScan": false,
  "deleteEmptyFolders": true,
  "discordWebhookConfigured": false,
  "appPublicUrl": "http://tower.local:8080",
  "pathMappings": [ { "plexPrefix": "/data/movies", "localPrefix": "/media/movies" } ],
  "excludedLibraries": [ "5" ],
  "updateChannel": "release",
  "lastScanAt": null,
  "nextScanAt": "2026-11-30T10:00:00+00:00",
  "deletionMethod": "plex",
  "protectionRule": "any",
  "protectInProgress": true,
  "perUserStateEnabled": false,
  "watchlistProtection": false,
  "notificationLanguage": "de"
}
```

The token and the webhook URL are never returned; only `hasPlexToken` and `discordWebhookConfigured`.

`PUT /api/settings` – body like GET plus the secrets, without the read-only fields:

```json
{
  "plexUrl": "http://192.168.1.10:32400",
  "plexToken": "",
  "inactivityDays": 180, "scanIntervalDays": 7, "dryRun": true, "autoDeleteOnScan": false, "deleteEmptyFolders": true,
  "discordWebhookUrl": "", "clearDiscordWebhook": false,
  "appPublicUrl": "http://tower.local:8080",
  "pathMappings": [ { "plexPrefix": "/data/movies", "localPrefix": "/media/movies" } ],
  "excludedLibraries": [ "5" ], "updateChannel": "release",
  "deletionMethod": "plex", "protectionRule": "allSeen", "protectInProgress": true,
  "perUserStateEnabled": true, "watchlistProtection": true, "notificationLanguage": "en"
}
```

→ `{ "ok": true, "nextScanAt": "2026-11-30T10:00:00+00:00" }`

Semantics:

- `plexToken` / `discordWebhookUrl` empty or missing = keep the stored value. `clearDiscordWebhook: true` removes the webhook.
- `plexUrl: null` (or missing) = unchanged.
- **The stored Plex token only ever goes to the server it was entered for.** A `plexUrl` with a different scheme, host or
  port than the stored one (a different base path on the same origin is fine) needs `plexToken` in the same request;
  otherwise nothing is saved and the answer is
  `400 { "code": "plex_token_required", "message": "Neue Plex-Adresse: Bitte das Plex-Token erneut eintragen.", "field": "plexToken" }`.
  Without any stored token (first setup) the URL alone is accepted. Per-user Plex tokens are never stored (they are
  fetched from plex.tv for the configured server on every scan and deletion), so there is nothing else to drop.
- `deletionMethod`, `protectionRule`, `protectInProgress`, `perUserStateEnabled`, `watchlistProtection`, `notificationLanguage`:
  `null`/missing = unchanged.
- Changing `scanIntervalDays` recalculates `nextScanAt` (last scan + interval, never in the past).
- `deletionMethod`: `"plex"` (default; Plex deletes the media, needs “Löschen von Medien erlauben” on the server) or
  `"filesystem"` (the app deletes the exact files plus sidecars; needs `pathMappings`).
- `protectionRule`: `"any"` (protected as soon as one included user watched recently) or `"allSeen"` (additionally kept
  until every included user has seen it).
- `protectInProgress`: items with a partially watched state are never candidates.
- `perUserStateEnabled`: read each user's own watch state from Plex (needs tokens, see Plex users).
- `watchlistProtection`: items on a watchlist of an included user are protected.

Validation errors (`400`, each with `field` = the request property of the same name, see "Request field of validation errors"):
`invalid_inactivity_days` (1–3650), `invalid_scan_interval` (1–365), `invalid_plex_url` (http/https only, no credentials,
query or fragment; param `problem` `empty`, `scheme` or `parts`), `invalid_plex_token`, `invalid_public_url`, `invalid_discord_webhook`,
`invalid_path_mapping` (params `problem` `too_many`, `too_long`, `not_absolute`, `root_not_allowed`, and `index`, `plexPrefix`, `localPrefix` of the
faulty rule), `invalid_excluded_libraries`, `invalid_deletion_method`, `invalid_protection_rule`, `invalid_notification_language`.

`POST /api/settings/test-plex` – `{ "plexUrl": "http://192.168.1.10:32400", "plexToken": "" }`

```json
{ "success": true, "serverName": "Tower", "version": "1.43.0.1000", "platform": "Linux",
  "machineIdentifier": "abc123", "allowMediaDeletion": false }
```

An empty token uses the stored one, but only for the stored URL. Different URL without a token → `400 plex_token_required`
(`field: "plexToken"`). No token at all → `400 plex_not_configured` (`field: "plexToken"`). Plex errors: `plex_unreachable`
(`field: "plexUrl"` for `kind` `unreachable`/`timeout`), `plex_unauthorized` (`field: "plexToken"`); both carry `params`. Show a hint when
`deletionMethod` is `"plex"` and `allowMediaDeletion` is `false`.

`POST /api/settings/test-webhook` – `{ "discordWebhookUrl": "" }` (empty = stored) → `{ "ok": true }`, or
`400 discord_webhook_missing` (`field: "discordWebhookUrl"`) / `400 discord_webhook_failed`. The latter has the reason as `cause`
(`discord_webhook_invalid`, `discord_http_error`, `discord_timeout`, `discord_unreachable`; `field: "discordWebhookUrl"` only for `discord_webhook_invalid`).

`GET /api/settings/libraries` → `[ { "key": "1", "title": "Filme", "type": "movie" } ]` (empty array if Plex is not configured).

## Candidates

`GET /api/candidates` → pending candidates, largest first:

```json
[
  {
    "id": 17, "plexRatingKey": "101", "plexGuid": "plex://movie/5d776825880197001ec967c4",
    "librarySectionId": "1", "libraryTitle": "Filme", "mediaType": "movie",
    "title": "Old Unwatched", "year": 2001,
    "filePath": "/data/movies/Old (2001)/Old (2001) - cd1.mkv", "mappedLocalPath": "/media/movies/Old (2001)/Old (2001) - cd1.mkv",
    "fileSizeBytes": 3000, "addedAt": "2025-10-19T10:00:00+00:00", "lastViewedAt": "2025-11-08T10:00:00+00:00",
    "viewCount": 1, "daysSinceTouched": 380, "status": "pending",
    "thumbPath": "/library/metadata/101/thumb/1", "thumbUrl": "/api/candidates/17/thumb",
    "detectedAt": "2026-11-23T10:00:00+00:00",
    "userActivity": [
      { "accountId": 1, "name": "owner", "lastViewedAt": "2025-11-08T10:00:00+00:00", "viewCount": 1, "inProgress": false, "source": "history" }
    ],
    "warnings": [
      { "code": "files_not_mapped", "message": "3 Datei(en) ohne passende Pfad-Zuordnung; Löschen über das Dateisystem würde abgelehnt.", "params": { "count": "3" } }
    ]
  }
]
```

- `mediaType`: `"movie"` or `"show"` (a show is one candidate with all its episodes; size is the sum).
- `lastViewedAt` / `viewCount` / `daysSinceTouched` are across all included users.
- `userActivity`: one row per included user with activity; `source` is `"history"` (server playback history) or `"state"`
  (the user's own watch state).
- `warnings`: **notices** (objects `{ code, message, params, cause? }`, see "Notices"), no longer plain strings. Candidates stored
  before this version still have strings in the database; they come out as `{ "code": null, "message": "<old text>", "params": {} }`
  (show the message as it is). The codes on a candidate are `files_not_mapped` and `no_plex_guid`.
- `thumbUrl` is `null` when there is no poster. Use it directly as `<img src>`.

`GET /api/candidates/{id}/thumb` → image bytes, `Cache-Control: private, max-age=86400`; `404 candidate_not_found` or
`404 thumb_not_available`. **The old `/api/plex/thumb?path=…` no longer exists.**

`POST /api/candidates/delete` – `{ "candidateIds": [17, 18], "dryRunOverride": null }` (`null` = use the setting)

```json
{
  "succeededCount": 1, "failedCount": 1, "skippedCount": 1, "freedBytes": 3000, "wasDryRun": false,
  "errors": [ { "candidateId": 18, "title": "Flat Show", "code": "path_not_mapped", "message": "Für den Plex-Pfad „/data/tv/Flat Show/s01e01.mkv“ passt keine Pfad-Zuordnung. Bitte die Pfad-Zuordnungen prüfen.",
                "params": { "plexPath": "/data/tv/Flat Show/s01e01.mkv" } } ],
  "skipped": [ { "candidateId": 19, "title": "Anna Recent", "code": "recently_watched", "message": "Zuletzt vor 2 Tag(en) angesehen (Schwelle 180 Tage).",
                 "params": { "basis": "viewed", "days": "2", "threshold": "180" } } ]
}
```

Every entry of `errors` and `skipped` is a notice plus `candidateId` and `title`: `code`, German `message`, `params` (always present,
`{}` when empty) and `cause` (only when the failure has one, for example `plex_delete_failed` and `user_state_unavailable`
with `scope=item`). The codes and their params are in "Notices".

Every item is checked again against fresh Plex data right before deletion; items that no longer qualify are skipped (and
leave the pending list). Request errors: `400 no_selection`, `400 too_many_items` (max 1000), `409 plex_media_deletion_disabled`
(method `plex`, server does not allow deletion), `409 scan_running` / `deletion_running`, `plex_history_unavailable`,
`409 scan_required` (the Plex user accounts, including the server owner's, are not known yet, e.g. right after the
update to this version: run a scan first; nothing was checked or deleted).

The re-check uses the same accounts as a scan: every account that appears in the item's fresh playback history counts,
also one that joined after the last scan. Candidates found by the release before this one are set to `skipped`
("bitte neu scannen") by the database update and are not deletable until a new scan lists them again.

A started batch runs to its end even if the browser is closed (only a shutdown stops it, between two items). The result
of every item (status, deletion log, activity log) is saved as soon as the item is done, so an abort later in the batch
never loses the record of what was deleted. An item kept ("Behalten") while the batch runs is not deleted.

Skip codes: `gone`, `keep_label`, `whitelisted` (also: kept or put on the whitelist while the batch was running),
`watchlist`, `watchlist_unavailable`, `in_progress`, `recently_watched`, `not_seen_by_all`, `no_users`,
`library_excluded` (the item's library was excluded in the settings after the scan, or the item now lies in an excluded library).
Per-item error codes: `path_mapping_missing`, `no_media_files`, `path_not_mapped`, `path_outside_mapping`, `file_not_found`,
`file_delete_failed`, `folder_unreadable` (the folder of the files could not be listed; nothing deleted), `plex_delete_failed`,
`plex_unreachable`, `plex_unauthorized`,
`plex_item_changed` (the ratingKey now names a different item: GUID, type or title differ from the scan, e.g. after a Plex
server change or re-import; not deleted, scan again),
`user_state_unavailable` (`perUserStateEnabled` and `protectInProgress` are on, but a user's own watch state could
not be read right now, for this item or at all via plex.tv; not deleted so a partly watched item is not missed; try again later).

`POST /api/candidates/{id}/keep` – `{ "reason": "Lieblingsfilm" }` (optional, max 200) → `{ "ok": true }`;
`404 candidate_not_found`, `400 reason_too_long`. Adds a whitelist entry (by ratingKey and Plex GUID).

## Scan

`POST /api/scan` – `{ "sendNotification": false }`

```json
{ "candidateCount": 2, "totalBytes": 3700, "scannedAt": "2026-11-23T10:00:00+00:00",
  "webhookSent": false, "webhookError": null, "webhookErrorNotice": null, "usersConsidered": 2,
  "warnings": [
    { "code": "plex_tv_users_unavailable",
      "message": "Benutzerliste von plex.tv nicht abrufbar: plex.tv lehnt die Anmeldung ab (HTTP 401, Benutzerliste bei plex.tv abfragen). Die Art der Konten (Home/Freigabe) bleibt unbekannt.",
      "params": {},
      "cause": { "code": "plex_tv_unauthorized", "message": "plex.tv lehnt die Anmeldung ab (HTTP 401, Benutzerliste bei plex.tv abfragen).",
                 "params": { "httpStatus": "401", "action": "plextv_read_users" } } }
  ] }
```

`warnings` is a list of **notices** (no longer plain strings). `webhookError` stays the German text; `webhookErrorNotice` is the same as a
notice (codes `discord_webhook_invalid`, `discord_http_error`, `discord_timeout`, `discord_unreachable`) or `null`.

The scan's warnings are non-fatal (plex.tv, watchlists, per-user state). Fatal: `plex_not_configured`, `plex_unreachable`,
`plex_unauthorized`, `plex_history_unavailable` (without history no candidate list is safe), `plex_accounts_unavailable`.

## Plex users

`GET /api/plex-users` → owner first, hidden accounts last:

```json
[
  { "accountId": 1, "name": "owner", "kind": "owner", "included": true, "hidden": false,
    "lastActivityAt": "2026-11-18T20:00:00+00:00", "viewCount": 120, "stateStatus": "ok", "stateError": null, "stateNotice": null,
    "hasPin": false, "pinProtected": false },
  { "accountId": 7, "name": "anna", "kind": "home", "included": true, "hidden": false,
    "lastActivityAt": "2026-11-21T19:00:00+00:00", "viewCount": 14, "stateStatus": "pinRequired",
    "stateError": "Dieser Home-Benutzer ist mit einer PIN geschützt. Bitte die PIN eintragen.",
    "stateNotice": { "code": "home_pin_required", "message": "Dieser Home-Benutzer ist mit einer PIN geschützt. Bitte die PIN eintragen.", "params": {} },
    "hasPin": false, "pinProtected": true },
  { "accountId": 8, "name": "", "kind": "unknown", "included": true, "hidden": true,
    "lastActivityAt": null, "viewCount": 0, "stateStatus": "notChecked", "stateError": null,
    "hasPin": false, "pinProtected": false }
]
```

- `kind`: `owner`, `home`, `shared`, `unknown` (not matched on plex.tv).
- `hidden`: no name and no activity (system accounts); show collapsed.
- `stateStatus` (per-user watch state): `ok`, `error`, `notChecked`, `pinRequired`, `disabled` (setting off). `stateError` is the German text;
  `stateNotice` is the same problem as a notice with code, params and cause (`null` when there is no problem). Rows saved before this
  version have a `stateNotice` with `code: null` and only the old message.
- `pinProtected`: plex.tv reports the Home user as PIN-protected. `hasPin`: a PIN is stored (never returned).

`PUT /api/plex-users/{accountId}` – `{ "included": false }`, `{ "pin": "1234" }` or `{ "clearPin": true }` → the updated
user (same shape). Errors: `404 plex_user_not_found`, `400 invalid_pin` (exactly 4 digits), `400 pin_not_applicable`
(owner or shared user). Excluded users no longer protect anything.

`POST /api/plex-users/refresh` → the list (same shape), re-read from Plex and plex.tv. `409 scan_running` while busy.

## Whitelist

`GET /api/whitelist` →
`[ { "id": 3, "plexRatingKey": "101", "plexGuid": "plex://movie/5d77…", "title": "Old Unwatched", "mediaType": "movie", "reason": "Manuell geschützt",
"reasonNotice": { "code": "manual_protection", "message": "Manuell geschützt", "params": {} }, "createdAt": "…" } ]`

`reasonNotice` is set when the reason is the default text "Manuell geschützt" (also on old rows) and `null` for a reason the user typed
(show `reason` as it is).

`DELETE /api/whitelist/{id}` → `{ "ok": true }` or `404 whitelist_entry_not_found`.

## Logs

`GET /api/logs` → newest 500:

```json
[ { "id": 41, "plexRatingKey": "101", "title": "Old Unwatched", "mediaType": "movie",
    "filePath": "/media/movies/Old (2001)/Old (2001) - cd1.mkv", "fileSizeBytes": 3000,
    "wasDryRun": false, "succeeded": false, "errorMessage": "Zuletzt vor 2 Tag(en) angesehen (Schwelle 180 Tage).",
    "executedAt": "2026-11-23T10:05:00+00:00", "outcome": "skipped", "method": "plex", "reason": "recently_watched",
    "notice": { "code": "recently_watched", "message": "Zuletzt vor 2 Tag(en) angesehen (Schwelle 180 Tage).",
                "params": { "basis": "viewed", "days": "2", "threshold": "180" } } } ]
```

- `outcome`: `deleted`, `dryRun`, `failed`, `skipped` (use this instead of `succeeded`/`wasDryRun`).
- `method`: `plex` or `filesystem`.
- `reason`: the stable skip or error code; `errorMessage`: the German text for `failed` and `skipped`.
- `notice`: the same skip or failure as a notice (`code`, `message`, `params`, `cause?`); `null` for `deleted`/`dryRun` and for rows written
  before params existed (they only have `reason` and `errorMessage`: show the message).
- Rows from before this version were converted: `outcome` comes from the old flags, `method` is `filesystem`.
- `triggeredBy` / `triggeredByUserId`: who started the deletion (user name, or `"System"` for the scheduler and
  auto-delete); `null` for rows from before user management.

`GET /api/updates` → `error` stays the German text of a failed check; `errorNotice` is the same as a notice (codes `update_github_http_error`,
`update_github_timeout`, `update_github_bad_response`, `update_github_unreachable`) or `null`.

## Notices: codes, params and texts

Several texts are produced by the server as finished German sentences. So that the English UI can show them too (and
keep their concrete numbers, paths and names), each of them has a stable `code` and `params` next to the German
`message`. This is the one table of all of them; the text is generated from the same catalog the server uses (a test
checks that this table and the catalog agree).

**Shape** (called a *notice* below), used everywhere a text can appear:

```json
{ "code": "users_history_only_enable_setting",
  "message": "Für 2 Benutzer sind nur abgeschlossene Wiedergaben … Genauer wird es mit „Eigenen Wiedergabestatus pro Benutzer lesen (plex.tv)“ unter App-Administration → Prüfregeln.",
  "params": { "count": "2", "setting": "perUserStateEnabled" } }
```

- `code`: stable English identifier, or `null` for a text stored before codes existed (old rows): show `message` as it is.
- `params`: object of **strings** (numbers are plain decimal text, ratingKeys and ids as text). Always present, `{}` when empty.
  Free text in params (titles, user names, paths, library names, GUIDs) is data from Plex or the user: show it as it is,
  never translate it. Keys with a fixed vocabulary are listed below (`action`, `setting`, types).
- `message`: the German sentence; the fallback when the frontend has no text for a code, and what "technical details" show.
- `cause` (only when present): a notice for the failure behind this one. The German `message` of the outer notice already
  contains the cause's message. In the table, the German text has the placeholder `{cause}` (the cause's message) or
  `{causeTrim}` (without its final period); render the outer text in the UI language with the **rendered cause** at that place.
  Texts that are just `{cause}` (for example `plex_delete_failed`) are rendered as their cause alone.
- **Variants:** a code can have several entries with a fixed param (`kind=timeout`, `situation=item_moved`). The frontend picks
  the text by code plus that param; the fixed param is always present in `params`.
- Where a notice is a *list entry* (`warnings`) it is the object above. Where it replaces a single text field, the old string
  field stays (German, unchanged) and a sibling `…Notice` field holds the notice (`null` when there is none or for old rows).
- Error bodies (`{ code, message, field?, params?, cause? }`) use the same `params` and `cause` for the codes in the table
  that say "Error body"; all other error codes have no params.

**Keys inside params**

- `action` (what the app was doing when a Plex or plex.tv call failed; `read_library` also carries `library`, the library title):

| Key | German label |
|---|---|
| `test_connection` | Verbindungstest |
| `read_libraries` | Bibliotheken lesen |
| `read_library` | Bibliothek lesen |
| `load_thumbnail` | Vorschaubild laden |
| `read_library_folders` | Bibliotheksordner lesen (Schutz der Bibliotheksordner) |
| `read_server_settings` | Servereinstellungen lesen |
| `check_user_state_before_delete` | Wiedergabestatus vor dem Löschen prüfen |
| `recheck_item_before_delete` | Eintrag vor dem Löschen erneut prüfen |
| `delete_item` | Eintrag in Plex löschen |
| `read_history` | Wiedergabeverlauf lesen |
| `read_accounts` | Benutzerkonten des Servers lesen |
| `read_server_id` | Server-Kennung lesen |
| `read_user_state` | Wiedergabestatus des Benutzers lesen |
| `plextv_read_owner` | Besitzerkonto bei plex.tv abfragen |
| `plextv_read_users` | Benutzerliste bei plex.tv abfragen |
| `plextv_read_shares` | Freigaben bei plex.tv abfragen |
| `plextv_switch_home_user` | Home-Benutzer bei plex.tv wechseln |
| `plextv_read_user_access` | Server-Zugriff des Benutzers bei plex.tv abfragen |
| `plextv_read_owner_watchlist` | Merkliste des Besitzers abfragen |
| `plextv_read_user_watchlist` | Merkliste eines Benutzers abfragen |

- `setting`: API name of a setting the text points at. `perUserStateEnabled` = the switch "Eigenen Wiedergabestatus pro Benutzer lesen
  (plex.tv)" (German UI label; the English UI calls it "Read each user's own watch state (plex.tv)"), found under
  App-Administration → "Prüfregeln" / rules tab.
- `nowType`, `scanType`: `movie`, `show`, `unknown` or the raw Plex type.
- `kind` (of `plex_unreachable`): `unreachable` (connection refused / host not found), `timeout`, `httpError` (Plex answered with `httpStatus`),
  `badResponse` (answer not readable). `plex_unauthorized` is its own code (token rejected, `httpStatus` 401/403).
- `origin`: scheme, host and port of the Plex server as typed in the settings.

**Notes**

- `user_state_unavailable` with `scope=batch`: `users` is the list of names (`, `-separated); the German `message` additionally holds each
  user's own error text in brackets (a different cause per user does not fit in params). The per-user causes are on the
  Plex users tab (`stateNotice`).
- `file_delete_failed`: `file` and `problem` describe the first file that could not be deleted, `count` is how many failed; the
  German `message` lists every failed file.
- `recently_watched` `days` and `threshold` are numbers as text (`days` is never negative).
- `plex_unreachable` and `plex_unauthorized` may come with any `action`; as an error body they always carry `origin`, `action` and `kind`
  (and `httpStatus`), the HTTP status of the answer is 502.

| Code | Variant | Params | Appears in | German text |
|---|---|---|---|---|
| `plex_unreachable` | `kind=unreachable` | `origin`, `action` | Plex request failure: cause of other notices, error body of every call to Plex | Plex-Server unter {origin} nicht erreichbar ({action}). Läuft der Server und stimmt die URL? |
| `plex_unreachable` | `kind=timeout` | `origin`, `action` | Plex request failure: cause of other notices, error body of every call to Plex | Plex-Server unter {origin} hat nicht rechtzeitig geantwortet ({action}). |
| `plex_unreachable` | `kind=httpError` | `origin`, `httpStatus`, `action` | Plex request failure: cause of other notices, error body of every call to Plex | Plex antwortete mit HTTP {httpStatus} ({action}). |
| `plex_unreachable` | `kind=badResponse` | `origin`, `action` | Plex request failure: cause of other notices, error body of every call to Plex | Plex lieferte eine unerwartete Antwort ({action}). |
| `plex_unauthorized` | – | `origin`, `httpStatus`, `action` | Plex request failure: cause of other notices, error body of every call to Plex | Plex lehnt das Token ab (HTTP {httpStatus}, {action}). Bitte das Token des Server-Besitzers eintragen. |
| `plex_history_unavailable` | – | – (+ `cause`) | Error body (scan and deletion abort); also a failure reason of a deletion item | {cause} Ohne den Verlauf ist nicht erkennbar, was andere Benutzer gesehen haben; der Vorgang wurde abgebrochen. |
| `plex_accounts_unavailable` | – | – (+ `cause`) | Error body (scan, user refresh) | {cause} |
| `plex_delete_failed` | – | – (+ `cause`) | Failure reason of a deletion item (method plex) | {cause} |
| `plex_tv_unreachable` | – | `action` | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv nicht erreichbar ({action}). |
| `plex_tv_timeout` | – | `action` | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv hat nicht rechtzeitig geantwortet ({action}). |
| `plex_tv_unauthorized` | – | `httpStatus`, `action` | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv lehnt die Anmeldung ab (HTTP {httpStatus}, {action}). |
| `plex_tv_http_error` | – | `httpStatus`, `action` | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv antwortete mit HTTP {httpStatus} ({action}). |
| `plex_tv_bad_response` | – | `action` | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv lieferte eine unerwartete Antwort ({action}). |
| `plex_tv_empty_response` | – | `action` | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv lieferte eine leere Antwort ({action}). |
| `plex_tv_no_switch_token` | – | – | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv lieferte beim Benutzerwechsel kein Token. |
| `plex_tv_watchlist_error` | – | – | plex.tv failure: cause of other notices, state error of a Plex user | plex.tv meldet einen Fehler beim Lesen der Merkliste. |
| `plex_tv_invalid_machine_id` | – | – | plex.tv failure: cause of other notices, state error of a Plex user | Die Server-Kennung (machineIdentifier) ist ungültig. |
| `stored_pin_unreadable` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | Gespeicherte PIN ist nicht mehr lesbar; bitte neu eingeben. |
| `server_id_missing` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | Der Plex-Server meldet keine Server-Kennung (machineIdentifier). |
| `plex_user_no_tv_account` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | Kein passendes plex.tv-Konto gefunden; es werden nur abgeschlossene Wiedergaben aus dem Verlauf verwendet. |
| `plex_shares_unreadable` | – | – (+ `cause`) | stateNotice of a Plex user; also the cause inside user_state_unreadable | Freigaben von plex.tv nicht lesbar: {cause} |
| `plex_user_no_share_token` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | plex.tv liefert für diesen Benutzer kein Zugriffstoken für diesen Server (Freigabe entfernt?). |
| `home_pin_required` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | Dieser Home-Benutzer ist mit einer PIN geschützt. Bitte die PIN eintragen. |
| `home_pin_rejected` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | plex.tv hat die gespeicherte PIN abgelehnt. Bitte die PIN prüfen. |
| `home_pin_demanded` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | plex.tv verlangt für diesen Home-Benutzer eine PIN. |
| `home_no_server_access` | – | – | stateNotice of a Plex user; also the cause inside user_state_unreadable | Dieser Home-Benutzer hat laut plex.tv keinen Zugriff auf diesen Server. |
| `plex_owner_unresolved` | – | – (+ `cause`) | Scan warning (warnings of the scan result) | Besitzerkonto konnte nicht über plex.tv bestimmt werden: {cause} Konto 1 gilt als Besitzer. |
| `plex_tv_users_unavailable` | – | – (+ `cause`) | Scan warning (warnings of the scan result) | Benutzerliste von plex.tv nicht abrufbar: {cause} Die Art der Konten (Home/Freigabe) bleibt unbekannt. |
| `users_history_only` | – | `count` | Scan warning (warnings of the scan result) | Für {count} Benutzer sind nur abgeschlossene Wiedergaben aus dem Plex-Verlauf bekannt; angefangene Wiedergaben dieser Benutzer sind nicht sichtbar. |
| `users_history_only_enable_setting` | – | `count`, `setting` | Scan warning (warnings of the scan result) | Für {count} Benutzer sind nur abgeschlossene Wiedergaben aus dem Plex-Verlauf bekannt; angefangene Wiedergaben dieser Benutzer sind nicht sichtbar. Genauer wird es mit „{setting}“ unter App-Administration → Prüfregeln. |
| `user_state_unreadable` | – | `user`, `accountId` (+ `cause`) | Scan warning (warnings of the scan result) | Wiedergabestatus von „{user}“ nicht lesbar: {cause} Es wird nur der Verlauf verwendet. |
| `labels_unreadable` | – | – | Scan warning (warnings of the scan result) | Labels einiger Einträge konnten nicht gelesen werden; diese Einträge wurden zur Sicherheit nicht aufgenommen. |
| `watchlist_no_plex_account` | – | `user` | Scan warning (warnings of the scan result) | Merkliste von „{user}“ nicht prüfbar: kein passendes plex.tv-Konto. |
| `watchlist_private` | – | `user` | Scan warning (warnings of the scan result) | Merkliste von „{user}“ ist privat und wird nicht berücksichtigt. |
| `watchlist_unreadable` | – | `user` (+ `cause`) | Scan warning (warnings of the scan result) | Merkliste von „{user}“ nicht lesbar: {cause} Bis sie wieder lesbar ist, bleiben alle Einträge geschützt. |
| `files_not_mapped` | – | `count` | Warning on a candidate (warnings of the candidate) | {count} Datei(en) ohne passende Pfad-Zuordnung; Löschen über das Dateisystem würde abgelehnt. |
| `no_plex_guid` | – | – | Warning on a candidate (warnings of the candidate) | Kein Plex-GUID (alter Metadaten-Agent); der Merklisten-Schutz kann diesen Eintrag nicht erkennen. |
| `keep_label` | – | – | Skip reason of a deletion item and log row | Hat in Plex das Label „keep“ oder „no-delete“. |
| `whitelisted` | – | – | Skip reason of a deletion item and log row | Steht auf der Schutzliste. |
| `whitelisted` | `situation=kept_during_batch` | – | Skip reason of a deletion item and log row | Wurde während des Löschvorgangs behalten. |
| `watchlist` | – | `users` | Skip reason of a deletion item and log row | Steht auf der Merkliste von {users}. |
| `watchlist_unavailable` | – | – | Skip reason of a deletion item and log row | Merklisten konnten nicht vollständig gelesen werden; zur Sicherheit geschützt. |
| `in_progress` | – | `users` | Skip reason of a deletion item and log row | Angefangen, aber nicht zu Ende gesehen von {users}. |
| `recently_watched` | `basis=viewed` | `days`, `threshold` | Skip reason of a deletion item and log row | Zuletzt vor {days} Tag(en) angesehen (Schwelle {threshold} Tage). |
| `recently_watched` | `basis=added` | `days`, `threshold` | Skip reason of a deletion item and log row | Erst vor {days} Tag(en) hinzugefügt (Schwelle {threshold} Tage). |
| `not_seen_by_all` | – | `users` | Skip reason of a deletion item and log row | Noch nicht gesehen von {users}. |
| `no_users` | – | – | Skip reason of a deletion item and log row | Kein einbezogener Benutzer vorhanden; die Regel „alle haben es gesehen“ kann nicht erfüllt werden. |
| `library_excluded` | `situation=excluded_in_settings` | `library` | Skip reason of a deletion item and log row | Die Bibliothek „{library}“ ist von der Prüfung ausgeschlossen. |
| `library_excluded` | `situation=item_moved` | `library` | Skip reason of a deletion item and log row | Der Eintrag liegt jetzt in der Bibliothek {library}, die von der Prüfung ausgeschlossen ist. |
| `gone` | `situation=invalid_key` | – | Skip reason of a deletion item and log row | Ungültige Plex-Kennung. |
| `gone` | `situation=missing` | – | Skip reason of a deletion item and log row | Existiert in Plex nicht mehr. |
| `gone` | `situation=no_episodes` | – | Skip reason of a deletion item and log row | Die Serie hat in Plex keine Episoden mehr. |
| `plex_item_changed` | – | `ratingKey`, `nowTitle`, `nowType`, `scanTitle`, `scanType` | Failure reason of a deletion item and log row | Unter der Plex-Kennung {ratingKey} liegt nicht mehr derselbe Eintrag: jetzt „{nowTitle}“ ({nowType}), beim Scan „{scanTitle}“ ({scanType}). Nicht gelöscht; bitte neu scannen. |
| `plex_item_changed` | `guidDiffers=true` | `ratingKey`, `nowTitle`, `nowType`, `nowGuid`, `scanTitle`, `scanType`, `scanGuid` | Failure reason of a deletion item and log row | Unter der Plex-Kennung {ratingKey} liegt nicht mehr derselbe Eintrag: jetzt „{nowTitle}“ ({nowType}, GUID {nowGuid}), beim Scan „{scanTitle}“ ({scanType}, GUID {scanGuid}). Nicht gelöscht; bitte neu scannen. |
| `user_state_unavailable` | `scope=batch` | `users` | Failure reason of a deletion item and log row | Der Wiedergabestatus von {users} ist gerade nicht lesbar. Nicht gelöscht, damit eine angefangene Wiedergabe nicht übersehen wird; bitte später erneut versuchen. |
| `user_state_unavailable` | `scope=item` | `user` (+ `cause`) | Failure reason of a deletion item and log row | Der Wiedergabestatus von „{user}“ ist gerade nicht lesbar ({causeTrim}). Nicht gelöscht, damit eine angefangene Wiedergabe nicht übersehen wird; bitte später erneut versuchen. |
| `path_mapping_missing` | – | – | Failure reason of a deletion item and log row | Löschen über das Dateisystem braucht mindestens eine Pfad-Zuordnung (Plex-Pfad → Container-Pfad). Bitte in den Einstellungen eintragen oder die Löschmethode „Plex“ wählen. |
| `no_media_files` | – | – | Failure reason of a deletion item and log row | Plex meldet für diesen Eintrag keine Dateien. |
| `path_not_mapped` | – | `plexPath` | Failure reason of a deletion item and log row | Für den Plex-Pfad „{plexPath}“ passt keine Pfad-Zuordnung. Bitte die Pfad-Zuordnungen prüfen. |
| `path_outside_mapping` | – | `path` | Failure reason of a deletion item and log row | Der Pfad „{path}“ liegt nicht innerhalb eines zugeordneten Ordners; Löschen verweigert. |
| `file_not_found` | – | `count`, `path` | Failure reason of a deletion item and log row | Keine der {count} Datei(en) wurde gefunden, z. B. „{path}“. Bitte die Pfad-Zuordnung prüfen. |
| `folder_unreadable` | `problem=permission` | `folder` | Failure reason of a deletion item and log row | Keine Berechtigung, den Ordner „{folder}“ zu lesen (PUID/PGID und Ordnerrechte prüfen). Nichts gelöscht. |
| `folder_unreadable` | `problem=io` | `folder` | Failure reason of a deletion item and log row | Der Ordner „{folder}“ konnte nicht gelesen werden (E/A-Fehler). Nichts gelöscht. |
| `file_delete_failed` | `problem=permission` | `file`, `count` | Failure reason of a deletion item and log row | Keine Berechtigung zum Löschen von „{file}“ (PUID/PGID und Ordnerrechte prüfen). |
| `file_delete_failed` | `problem=io` | `file`, `count` | Failure reason of a deletion item and log row | Datei „{file}“ konnte nicht gelöscht werden (in Benutzung oder E/A-Fehler). |
| `discord_webhook_invalid` | – | – | webhookErrorNotice of the scan result; cause of discord_webhook_failed | Ungültige Discord-Webhook-URL (muss mit https://discord.com/api/webhooks/ beginnen). |
| `discord_http_error` | – | `httpStatus` | webhookErrorNotice of the scan result; cause of discord_webhook_failed | Discord antwortete mit HTTP {httpStatus}. Ist der Webhook noch gültig? |
| `discord_timeout` | – | `seconds` | webhookErrorNotice of the scan result; cause of discord_webhook_failed | Discord hat nicht innerhalb von {seconds} Sekunden geantwortet. |
| `discord_unreachable` | – | – | webhookErrorNotice of the scan result; cause of discord_webhook_failed | Discord ist nicht erreichbar (Netzwerk- oder DNS-Fehler). |
| `discord_webhook_failed` | – | – (+ `cause`) | Error body of the webhook test | {cause} |
| `update_github_http_error` | – | `httpStatus` | errorNotice of the update check | GitHub antwortete mit HTTP {httpStatus}; die Update-Prüfung ist gerade nicht möglich. |
| `update_github_timeout` | – | `seconds` | errorNotice of the update check | GitHub hat nicht innerhalb von {seconds} Sekunden geantwortet. |
| `update_github_bad_response` | – | – | errorNotice of the update check | GitHub lieferte eine unerwartete Antwort. |
| `update_github_unreachable` | – | – | errorNotice of the update check | GitHub ist nicht erreichbar (Netzwerk- oder DNS-Fehler). |
| `manual_protection` | – | – | reasonNotice of a whitelist entry created by "Behalten" without a reason | Manuell geschützt |
| `invalid_user_name` | – | `min`, `max` | Error body | Der Benutzername muss {min}–{max} Zeichen lang sein und darf nur Buchstaben (A–Z), Ziffern sowie . _ - enthalten. |
| `user_name_reserved` | – | `userName` | Error body | Der Benutzername „{userName}“ ist reserviert: Unter „System“ erscheinen im Aktivitätsprotokoll die automatischen Vorgänge (Zeitplan). Bitte einen anderen Namen wählen. |
| `user_name_taken` | – | `userName` | Error body | Den Benutzernamen „{userName}“ gibt es bereits (Groß-/Kleinschreibung zählt nicht). |
| `password_too_short` | – | `min` | Error body | Das Passwort muss mindestens {min} Zeichen lang sein. |
| `password_too_long` | – | `max` | Error body | Das Passwort darf höchstens {max} Zeichen lang sein. |
| `account_locked` | – | `minutes` | Error body | Das Konto ist nach zu vielen Fehlversuchen vorübergehend gesperrt. Bitte in {minutes} Minute(n) erneut versuchen. |
| `too_many_items` | – | `max` | Error body | Es können höchstens {max} Einträge auf einmal gelöscht werden. |
| `reason_too_long` | – | `max` | Error body | Der Grund darf höchstens {max} Zeichen lang sein. |
| `candidate_not_found` | – | `id` | Error body | Kandidat #{id} wurde nicht gefunden. |
| `user_not_found` | – | `id` | Error body | Benutzer #{id} wurde nicht gefunden. |
| `plex_user_not_found` | – | `accountId` | Error body | Plex-Konto {accountId} ist nicht bekannt. Bitte zuerst die Benutzerliste aktualisieren. |
| `whitelist_entry_not_found` | – | `id` | Error body | Schutzlisten-Eintrag #{id} wurde nicht gefunden. |
| `manual_not_found` | – | `file` | Error body | Das Handbuch „{file}“ ist in dieser Installation nicht enthalten. |
| `request_too_large` | – | `maxKb` | Error body | Die Anfrage ist zu groß (maximal {maxKb} KB). |
| `host_not_allowed` | – | `host`, `envVar` | Error body | Zugriff über den Hostnamen „{host}“ ist nicht erlaubt (Schutz gegen DNS-Rebinding). Trage den Namen in der Umgebungsvariable {envVar} ein (mehrere kommagetrennt), setze ihn als öffentliche App-Adresse in den Einstellungen oder öffne die App über ihre IP-Adresse. |
| `invalid_inactivity_days` | – | `min`, `max` | Error body | Die Inaktivitätsdauer muss zwischen {min} und {max} Tagen liegen. |
| `invalid_scan_interval` | – | `min`, `max` | Error body | Das Scan-Intervall muss zwischen {min} und {max} Tagen liegen. |
| `invalid_plex_url` | `problem=empty` | – | Error body | Die Plex-URL ist leer. |
| `invalid_plex_url` | `problem=scheme` | – | Error body | Die Plex-URL muss mit http:// oder https:// beginnen, z. B. http://192.168.1.10:32400. |
| `invalid_plex_url` | `problem=parts` | – | Error body | Die Plex-URL darf keine Zugangsdaten, keine Parameter (?) und keinen Anker (#) enthalten. |
| `invalid_path_mapping` | `problem=too_many` | `max` | Error body | Es sind höchstens {max} Pfad-Zuordnungen erlaubt. |
| `invalid_path_mapping` | `problem=too_long` | `index`, `max` | Error body | Ein Pfad in den Pfad-Zuordnungen ist zu lang (maximal {max} Zeichen). |
| `invalid_path_mapping` | `problem=not_absolute` | `index`, `plexPrefix`, `localPrefix` | Error body | Pfad-Zuordnung „{plexPrefix}“ → „{localPrefix}“: beide Pfade müssen absolut sein (z. B. /data/movies → /media/movies). |
| `invalid_path_mapping` | `problem=root_not_allowed` | `index`, `plexPrefix`, `localPrefix` | Error body | Pfad-Zuordnung „{plexPrefix}“ → „{localPrefix}“: das Wurzelverzeichnis ist als lokaler Pfad nicht erlaubt. |

## Request field of validation errors (`field`)

An error that concerns one input carries `field`: the exact name of the request property (camelCase; for the activity filter
the query parameter). Show the message next to that input. Errors that concern no single input (`invalid_credentials`,
`account_locked`, `rate_limited`, `scan_running`, …) have no `field`.

| Request | `field` | Codes |
|---|---|---|
| `POST /api/auth/setup` | `setupCode` | `invalid_setup_code` |
| | `userName` | `invalid_user_name`, `user_name_reserved`, `user_name_taken` |
| | `password` | `password_too_short`, `password_too_long`, `password_needs_letter`, `password_needs_digit`, `password_equals_user_name` |
| `POST /api/auth/login/2fa` | `code` | `invalid_two_factor_code` |
| | `recoveryCode` | `invalid_recovery_code` |
| `POST /api/account/password` | `currentPassword` | `invalid_current_password` |
| | `newPassword` | `password_too_short`, `password_too_long`, `password_needs_letter`, `password_needs_digit`, `password_equals_user_name`, `password_unchanged` |
| `PUT /api/account/preferences` | `language` | `invalid_language` |
| | `theme` | `invalid_theme` |
| `POST /api/account/2fa/confirm` | `code` | `invalid_two_factor_code` |
| `POST /api/account/2fa/disable` | `password` | `invalid_current_password` |
| | `code` | `invalid_two_factor_code` |
| `POST /api/account/2fa/recovery-codes` | `password` | `invalid_current_password` |
| `POST /api/admin/users` | `userName` | `invalid_user_name`, `user_name_reserved`, `user_name_taken` (409) |
| | `role` | `invalid_role` |
| | `initialPassword` | `password_*` (as above) |
| `PUT /api/admin/users/{id}` | `role` | `invalid_role`, `cannot_demote_self` (409), `last_admin` (409, when the role change would leave no admin) |
| | `disabled` | `cannot_disable_self` (409), `last_admin` (409, when disabling would leave no admin) |
| `POST /api/admin/users/{id}/reset-password` | `newPassword` | `password_*` (as above) |
| `PUT /api/admin/security` | `enforce2Fa` | `invalid_request` (missing) |
| `GET /api/admin/activity` | `userName`, `action`, `actor` | `invalid_request` (filter too long / unknown value) |
| `PUT /api/settings` | `inactivityDays` | `invalid_inactivity_days` |
| | `scanIntervalDays` | `invalid_scan_interval` |
| | `plexUrl` | `invalid_plex_url` |
| | `plexToken` | `invalid_plex_token`, `plex_token_required` |
| | `appPublicUrl` | `invalid_public_url` |
| | `discordWebhookUrl` | `invalid_discord_webhook` |
| | `pathMappings` | `invalid_path_mapping` (param `index`: position in the sent list, from 0) |
| | `excludedLibraries` | `invalid_excluded_libraries` |
| | `deletionMethod`, `protectionRule`, `notificationLanguage` | `invalid_deletion_method`, `invalid_protection_rule`, `invalid_notification_language` |
| `POST /api/settings/test-plex` | `plexToken` | `plex_token_required`, `plex_not_configured` (no token at all), `plex_unauthorized` (token rejected) |
| | `plexUrl` | `invalid_plex_url`, `plex_unreachable` with `kind` `unreachable` or `timeout` |
| `POST /api/settings/test-webhook` | `discordWebhookUrl` | `discord_webhook_missing`; `discord_webhook_failed` only when its `cause` is `discord_webhook_invalid` |
| `POST /api/candidates/delete` | `candidateIds` | `no_selection`, `too_many_items` |
| `POST /api/candidates/{id}/keep` | `reason` | `reason_too_long` |
| `PUT /api/plex-users/{accountId}` | `pin` | `invalid_pin`, `pin_not_applicable` |

## Error codes (complete list)

| Code | HTTP | Meaning |
|---|---|---|
| `csrf_header_missing` | 403 | `X-Requested-With` header missing |
| `host_not_allowed` | 400 | Host not on the allowlist (`ALLOWED_HOSTS`) |
| `rate_limited` | 429 | Too many requests |
| `request_too_large` | 413 | Body over 64 KB |
| `unsupported_media_type` | 415 | Not JSON |
| `invalid_request` | 400 | Malformed JSON or parameters |
| `not_found` | 404 | Unknown API route |
| `internal_error` | 500 | Unexpected; has `errorId` |
| `scan_running`, `deletion_running` | 409 | Busy lock |
| `secret_unreadable` | 409 | Stored token/webhook cannot be decrypted (key folder lost); enter it again |
| `plex_not_configured` | 400 | No Plex URL/token |
| `plex_token_required` | 400 | The token must be entered again: PUT settings with a new scheme, host or port (answer carries `field: "plexToken"`); test-plex with any other URL than the stored one |
| `scan_required` | 409 | Deletion refused: Plex accounts (owner included) not known yet, run a scan |
| `plex_unreachable`, `plex_unauthorized` | 502 | Plex not reachable / token rejected; `params` `origin`, `action`, `kind`, `httpStatus` |
| `plex_history_unavailable` | 502 | Playback history unreadable (scan/delete aborted); the Plex failure is the `cause` |
| `plex_accounts_unavailable` | 502 | Account list unreadable; the Plex failure is the `cause` |
| `plex_media_deletion_disabled` | 409 | Method `plex`, server disallows deletion |
| `candidate_not_found`, `thumb_not_available`, `plex_user_not_found`, `whitelist_entry_not_found`, `manual_not_found` | 404 | Not found |
| `no_selection`, `too_many_items`, `reason_too_long`, `invalid_pin`, `pin_not_applicable` | 400 | Request invalid |
| `invalid_*` (settings, see above) | 400 | Settings validation |
| `discord_webhook_missing`, `discord_webhook_failed` | 400 | Webhook test |
| `not_authenticated` | 401 | No valid session; call `POST /api/auth/refresh` once, then show the login |
| `forbidden` | 403 | Role does not allow it (viewer on an admin endpoint) |
| `password_change_required`, `two_factor_setup_required` | 403 | Pending obligation, only the resolving endpoints work |
| `invalid_credentials`, `invalid_two_factor_code`, `invalid_recovery_code`, `two_factor_session_expired` | 401 | Sign-in step failed |
| `account_locked`, `account_disabled`, `invalid_setup_code` | 403 | Sign-in refused |
| `setup_already_done`, `user_name_taken`, `last_admin`, `cannot_demote_self`, `cannot_disable_self`, `cannot_delete_self`, `two_factor_enforced`, `two_factor_required_for_enforce`, `two_factor_already_enabled`, `two_factor_not_enabled`, `refresh_superseded` | 409 | Conflict, see the endpoint |
| `invalid_user_name`, `user_name_reserved`, `invalid_role`, `password_too_short`, `password_too_long`, `password_needs_letter`, `password_needs_digit`, `password_equals_user_name`, `password_unchanged`, `invalid_current_password`, `two_factor_setup_missing`, `invalid_language`, `invalid_theme` | 400 | Request invalid |
| `user_not_found` | 404 | Not found |

## Response headers

`Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'`
– no inline scripts and no external hosts in the frontend. Also `X-Content-Type-Options: nosniff` and the existing headers.

---

## Sign-in and user management

### Who may call what

| Access | Endpoints |
|---|---|
| Public (no session) | `GET /api/health`, `/api/version`, `/api/meta`; `GET /api/auth/status`; `POST /api/auth/setup`, `/login`, `/login/2fa`, `/refresh`, `/logout`; the static UI files |
| Viewer and admin | `GET /api/dashboard`; `GET /api/candidates`, `GET /api/candidates/{id}/thumb`, `POST /api/candidates/{id}/keep`; `GET /api/whitelist`; `GET /api/logs`; `GET /api/manual/{lang}`; `GET /api/updates` (without `force`); everything under `/api/account` |
| Admin only | `POST /api/scan`; `POST /api/candidates/delete`; `DELETE /api/whitelist/{id}`; everything under `/api/settings`, `/api/plex-users`, `/api/admin`; `GET /api/updates?force=true` |

Everything not public answers `401 not_authenticated` without a valid session and `403 forbidden` for a viewer on an
admin endpoint. The check runs on the server for every request.

**Pending obligations.** A user with `mustChangePassword` can only call `POST /api/account/password`; a user with
`mustSetup2Fa` only `POST /api/account/2fa/setup` and `/2fa/confirm`. With both, both work (any order). Status, refresh
and logout always work. Every other endpoint answers `403 password_change_required` or `403 two_factor_setup_required`.

### Sessions (cookies)

| Cookie | Content | Path | Lifetime |
|---|---|---|---|
| `par_at` | Access ticket (ASP.NET cookie authentication, encrypted with Data Protection, no sliding) | `/api` | 15 minutes |
| `par_rt` | Random 256-bit refresh token; only its SHA-256 hash is stored | `/api/auth` | 14 days sliding, 30 days absolute from sign-in |
| `par_2fa` | Pending second factor after a correct password (encrypted, time-limited) | `/api/auth/login` | 5 minutes |

All cookies are `HttpOnly`, `SameSite=Strict`, and `Secure` when the request arrived over HTTPS. Behind a
TLS-terminating reverse proxy set the environment variable `TRUSTED_PROXIES` (comma-separated IPs or CIDR ranges of the
proxy, e.g. `172.17.0.1` or `10.0.0.0/8`); only then are `X-Forwarded-For`/`-Proto` honoured, which makes the cookies
`Secure` and the rate limits see the real client address. The CSRF header rule applies to all auth endpoints too.
Responses under `/api/auth`, `/api/account` and `/api/admin` carry `Cache-Control: no-store`.

**Frontend flow:** on `401 not_authenticated` call `POST /api/auth/refresh` **once** (single-flight across tabs, e.g.
`navigator.locks`), then repeat the request; if refresh answers `401`, show the login. `409 refresh_superseded` means another
tab rotated the token a moment ago: just repeat the original request. Do not treat the `401` codes of the sign-in steps
(`invalid_credentials`, `invalid_two_factor_code`, `invalid_recovery_code`, `two_factor_session_expired`) as session expiry.

Every refresh rotates the token. Presenting an already rotated token again (later than 5 seconds after its rotation)
revokes the whole sign-in (all tokens of that family) and is written to the activity log as `refresh_token_reuse`.
A token that was ended on purpose without being rotated (logout, password change or reset, role change, disable, 2FA
reset) only answers `401 not_authenticated`, without a `refresh_token_reuse` entry. Rotation and the new token are
written together in one transaction that a closed tab cannot interrupt halfway.
Disabling a user, changing their role, a password change or reset, and a 2FA reset or disable end **all** sessions of that
user immediately (security stamp checked on every request, cached at most 30 s, invalidated at once by the app itself).
After an own password change or own 2FA disable the current browser gets a fresh session; all others end.

### Rules returned by the server

`passwordRules` and `userNameRules` in every status response are the single source; validate live with them.

- Password: 10–128 characters, at least one letter and one digit, not equal to the user name (ignoring case).
- User name: 3–32 characters `[A-Za-z0-9._-]`, unique ignoring case. `reserved` lists names no account may have
  (`["system"]`, ignoring case: it is how the scheduler appears in the activity log) → `400 user_name_reserved`
  (setup and admin create).
- Lockout: 5 failed password or 2FA checks in a row **for one user name from one client network** (IPv4 address, IPv6 /64)
  lock that name for that network for 15 minutes (`403 account_locked`); a streak ends after 15 minutes without a failure.
  The same user signing in from another network is not affected. Unknown user names lock exactly the same way (the
  answers never reveal whether a name exists). Wrong current passwords and 2FA codes in `/api/account` (password change,
  2FA disable, new recovery codes) count toward the same lockout. Lifted by: an admin's password reset or re-enabling the
  account (all networks), a successful sign-in (that network), or **restarting the app/container (all lockouts; the
  start log says „Anmeldesperren: Mit diesem Start sind alle Sperren nach Fehlversuchen aufgehoben.“)**. Behind a reverse
  proxy without `TRUSTED_PROXIES` every client has the proxy's address, so all clients behind it count as one network.

### `GET /api/auth/status`

```json
{
  "setupRequired": false,
  "authenticated": true,
  "twoFactorRequired": false,
  "user": {
    "id": 1, "userName": "admin", "role": "admin", "twoFactorEnabled": true,
    "mustSetup2Fa": false, "mustChangePassword": false, "preferredLanguage": "de", "preferredTheme": null
  },
  "passwordRules": { "minLength": 10, "maxLength": 128, "requireLetter": true, "requireDigit": true, "notEqualUserName": true },
  "userNameRules": { "minLength": 3, "maxLength": 32, "pattern": "^[A-Za-z0-9._-]+$", "caseInsensitiveUnique": true, "reserved": [ "system" ] }
}
```

`user` is `null` when not signed in. `setupRequired: true` = no admin exists yet; show the setup form.

### `POST /api/auth/setup`

First admin. While no admin exists, every start writes a fresh one-time code (format `XXXX-XXXX-XXXX`, letters without
I/O, digits 2–9) to `setup-code.txt` in the config folder (readable only by the app's user); the log names only the path:
`Ersteinrichtung: Der Einmal-Code liegt in /config/setup-code.txt`. Case and dashes do not matter.

```json
{ "setupCode": "7KQ2-M9XD-H4TB", "userName": "admin", "password": "Mein-Passwort-2026" }
```

→ the status object (signed in). The file is deleted, the code is void. Errors: `403 invalid_setup_code`,
`409 setup_already_done`, `400 invalid_user_name` / `password_*`, `429 rate_limited`. File lost: restart the container,
a new code is written. There is no self-registration.

### `POST /api/auth/login`

```json
{ "userName": "anna", "password": "Mein-Passwort-2026" }
```

→ either the status object (signed in), or, for users with 2FA, `{ "twoFactorRequired": true }` plus the `par_2fa` cookie.
Errors: `401 invalid_credentials` (same answer for unknown names), `403 account_locked` (also for unknown names, see
Lockout), `403 account_disabled`, `429 rate_limited`.

### `POST /api/auth/login/2fa`

```json
{ "code": "123456" }
```

or

```json
{ "recoveryCode": "7KQ2M-9XDH4" }
```

→ the status object. TOTP: RFC 6238, SHA-1, 30 s, 6 digits, ±1 step; a code is accepted only once (a code from the same
or an earlier step is a replay). Recovery codes are single use. Errors: `401 invalid_two_factor_code`,
`401 invalid_recovery_code`, `401 two_factor_session_expired` (more than 5 minutes since the password step: log in again),
`403 account_locked`, `429 rate_limited`.

### `POST /api/auth/refresh`, `POST /api/auth/logout`

Refresh → the status object with new cookies, or `401 not_authenticated`, or `409 refresh_superseded`.
Logout → `{ "ok": true }` (revokes this browser's sign-in and deletes the cookies; always succeeds).

### Own account (`/api/account`, viewer and admin)

`GET /api/account`

```json
{ "id": 2, "enforce2Fa": false, "userName": "anna", "role": "viewer", "twoFactorEnabled": true, "recoveryCodesRemaining": 9,
  "mustSetup2Fa": false, "mustChangePassword": false, "preferredLanguage": "en", "preferredTheme": "dark",
  "createdAt": "2026-11-23T10:00:00+00:00", "lastLoginAt": "2026-11-23T11:00:00+00:00" }
```

`PUT /api/account/preferences` – `{ "language": "en", "theme": "" }`: missing or `null` = unchanged, `""` = reset to the
browser/system default, otherwise `de`/`en` and `light`/`dark`. → the `user` object of the status. Errors:
`400 invalid_language`, `400 invalid_theme`.

`POST /api/account/password` – `{ "currentPassword": "…", "newPassword": "…" }` → the status object (fresh session for this
browser; other sessions end). Errors: `400 invalid_current_password`, `400 password_*`, `400 password_unchanged`,
`403 account_locked` (too many wrong current passwords, see Lockout), `429 rate_limited`.

`POST /api/account/2fa/setup` (no body) →

```json
{ "secret": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
  "otpauthUri": "otpauth://totp/Plex%20Auto%20Remover:anna?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Plex%20Auto%20Remover&algorithm=SHA1&digits=6&period=30",
  "issuer": "Plex Auto Remover", "digits": 6, "period": 30, "algorithm": "SHA1" }
```

The server returns **no QR image**: the frontend renders `otpauthUri` as a QR code with a permissively licensed library and
also shows `secret` for manual entry. Calling setup again before confirming replaces the secret. `409 two_factor_already_enabled`.

`POST /api/account/2fa/confirm` – `{ "code": "123456" }` →

```json
{ "recoveryCodes": [ "7KQ2M-9XDH4", "P3WZA-R8NFC", "… 10 in total …" ] }
```

Shown **once**; only hashes are stored. Errors: `400 invalid_two_factor_code`, `400 two_factor_setup_missing`,
`409 two_factor_already_enabled`.

`POST /api/account/2fa/disable` – `{ "password": "…", "code": "123456" }` → the status object (fresh session).
Errors: `409 two_factor_enforced` (instance-wide 2FA is on), `409 two_factor_not_enabled`, `400 invalid_current_password`,
`400 invalid_two_factor_code`, `403 account_locked`. Wrong passwords and codes count toward the lockout. If 2FA
becomes enforced while the request runs, the answer is `409 two_factor_enforced` and 2FA stays on.

`POST /api/account/2fa/recovery-codes` – `{ "password": "…" }` → `{ "recoveryCodes": [ … ] }` (the old ones are void).
Errors: `409 two_factor_not_enabled`, `400 invalid_current_password`, `403 account_locked`, `429 rate_limited`.

Passkeys (WebAuthn) are not part of this version.

### Admin: users (`/api/admin`, admin only)

`GET /api/admin/users`

```json
[ { "id": 1, "userName": "admin", "role": "admin", "disabled": false, "twoFactorEnabled": true, "mustSetup2Fa": false,
    "mustChangePassword": false, "lockedUntil": null, "createdAt": "2026-11-23T10:00:00+00:00", "lastLoginAt": "2026-11-23T11:00:00+00:00" } ]
```

`POST /api/admin/users` – `{ "userName": "anna", "role": "viewer", "initialPassword": "Start-Passwort-1" }` → the user
(`mustChangePassword: true`; `mustSetup2Fa: true` while 2FA is enforced). Errors: `400 invalid_user_name`, `400 user_name_reserved`, `400 invalid_role`,
`400 password_*`, `409 user_name_taken`.

`PUT /api/admin/users/{id}` – `{ "role": "admin" }`, `{ "disabled": true }` or both → the user. Errors: `404 user_not_found`,
`409 cannot_demote_self`, `409 cannot_disable_self`, `409 last_admin` (would leave no active admin; checked and changed in
one statement). Enabling also lifts a lockout.

`POST /api/admin/users/{id}/reset-2fa` → the user (2FA removed, recovery codes void, sessions ended).

`POST /api/admin/users/{id}/reset-password` – `{ "newPassword": "…" }` → the user (`mustChangePassword: true`, lockout lifted,
sessions ended).

`DELETE /api/admin/users/{id}` → `{ "ok": true }`. Errors: `409 cannot_delete_self`, `409 last_admin`, `404 user_not_found`.
Activity-log and deletion-log rows keep the user name.

### Admin: security

`GET /api/admin/security` → `{ "enforce2Fa": false }`

`PUT /api/admin/security` – `{ "enforce2Fa": true }` → `{ "enforce2Fa": true, "affectedUsers": 3 }`. Users without 2FA get
`mustSetup2Fa` at once (running sessions included). Turning it off clears the obligation. `409 two_factor_required_for_enforce`
when the acting admin has no 2FA yet.

### Admin: activity log

`GET /api/admin/activity?from=2026-11-01T00:00:00Z&to=2026-11-30T23:59:59Z&userName=anna&action=login_failed&page=1&pageSize=50`
(all optional; `pageSize` 1–200, default 50; newest first; `userName` exact, ignoring case).
`actor=system` selects only the scheduler's own entries (`userId` is `null` and `userName` is `"System"`); no account
can mix in, because the name „system“ is reserved. Any other `actor` value → `400 invalid_request`. For the
"System" choice of a user filter, use `actor=system` instead of `userName=System`.

```json
{
  "items": [
    { "id": 812, "at": "2026-11-23T11:02:11.123+00:00", "userId": 2, "userName": "anna", "action": "login_failed",
      "target": "anna", "details": { "reason": "password", "streak": 3 }, "ip": "192.168.1.20" }
  ],
  "total": 1, "page": 1, "pageSize": 50
}
```

Append-only: there is no endpoint to change or delete entries, and database triggers abort every UPDATE and DELETE.
`userName` is `"System"` for the scheduler; for a failed login with an unknown name it is the submitted name and `userId` is `null`.
A sign-in attempt under the reserved name „system“ is stored with an empty `userName` (target keeps the submitted name),
so it never looks like a scheduler entry.

| Action | Target | Details |
|---|---|---|
| `setup_completed` | user | `role` |
| `setup_failed` | submitted name | `reason` (`invalid_setup_code`); the code itself is never logged |
| `login_succeeded` | user | `method` (`password`, `totp`, `recovery_code`) |
| `login_failed` | submitted name | `reason` (`unknown_user`, `password`, `totp`, `recovery_code`, `disabled`, `reauth_password`, `reauth_totp`), `streak`; `reason: "locked"` (attempt while locked, no streak) |
| `account_locked` | submitted name or user | `streak`, `minutes`, `network` (IPv4 address or IPv6 /64 the lock applies to) |
| `logout` | user | – |
| `refresh_token_reuse` | user | `familyId` (first 8 chars), `tokenCreatedAt` |
| `password_changed`, `password_reset` | user | – |
| `two_factor_enabled`, `two_factor_disabled`, `recovery_codes_regenerated` | user | – |
| `two_factor_reset` | user | `wasEnabled` |
| `recovery_code_used` | user | `remaining` |
| `enforce_2fa_changed` | – | `enforce2Fa`, `affectedUsers` |
| `user_created`, `user_deleted` | user | `role` |
| `user_role_changed` | user | `from`, `to` |
| `user_disabled`, `user_enabled` | user | – |
| `settings_changed` | `settings` | `keys` (names of changed settings; secrets only by name, never values) |
| `scan_started` | – | `trigger` (`manual`, `scheduled`) |
| `scan_finished` | – | `trigger`, `candidateCount`, `totalBytes`, `warningCount` |
| `scan_failed` | – | `trigger`, `code` |
| `deletion` | media title | `candidateId`, `ratingKey`, `outcome`, `method`, `reason`, `sizeBytes` |
| `candidate_kept` | media title | `candidateId`, `ratingKey`, `newWhitelistEntry` |
| `whitelist_removed` | media title | `entryId`, `ratingKey` |
| `plex_user_changed` | Plex user name | `accountId`, `included`, `pinSet`, `pinCleared` |
| `plex_users_refreshed` | – | `accounts` |
