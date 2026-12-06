namespace PlexAutoRemover.Services;

/// <summary>
/// The notice catalog: every server-produced text that reaches the browser with a stable code and params. Each entry
/// holds the German sentence as a template; building a notice fills the template, so message and params can never
/// drift apart. A code can have several variants (same code, different fixed param); the frontend picks the text by
/// code plus that param. The table in <c>backend/API.md</c> is generated from this class and checked by a test.
/// </summary>
public static class Notices
{
    // Must stay the first static field: every Def below registers itself here while the type initialises.
    private static readonly List<NoticeDef> Registry = [];

    public static IReadOnlyList<NoticeDef> All => Registry;

    private static NoticeDef Def(string code, string where, string template, params string[] paramNames) =>
        Register(new NoticeDef(code, template, paramNames, [], where));

    private static NoticeDef Variant(string code, string fixedKey, string fixedValue, string where, string template, params string[] paramNames) =>
        Register(new NoticeDef(code, template, paramNames, [new(fixedKey, fixedValue)], where));

    private static NoticeDef Register(NoticeDef def)
    {
        Registry.Add(def);
        return def;
    }

    // ---------------------------------------------------------------- failures of Plex (cause of other notices, also error bodies)

    private const string PlexCall = "Plex request failure: cause of other notices, error body of every call to Plex";

    public static readonly NoticeDef PlexUnreachable = Variant("plex_unreachable", "kind", "unreachable", PlexCall,
        "Plex-Server unter {origin} nicht erreichbar ({action}). Läuft der Server und stimmt die URL?", "origin", "action");

    public static readonly NoticeDef PlexTimeout = Variant("plex_unreachable", "kind", "timeout", PlexCall,
        "Plex-Server unter {origin} hat nicht rechtzeitig geantwortet ({action}).", "origin", "action");

    public static readonly NoticeDef PlexHttpError = Variant("plex_unreachable", "kind", "httpError", PlexCall,
        "Plex antwortete mit HTTP {httpStatus} ({action}).", "origin", "httpStatus", "action");

    public static readonly NoticeDef PlexBadResponse = Variant("plex_unreachable", "kind", "badResponse", PlexCall,
        "Plex lieferte eine unerwartete Antwort ({action}).", "origin", "action");

    public static readonly NoticeDef PlexUnauthorized = Def("plex_unauthorized", PlexCall,
        "Plex lehnt das Token ab (HTTP {httpStatus}, {action}). Bitte das Token des Server-Besitzers eintragen.", "origin", "httpStatus", "action");

    public static readonly NoticeDef PlexHistoryUnavailable = Def("plex_history_unavailable",
        "Error body (scan and deletion abort); also a failure reason of a deletion item",
        "{cause} Ohne den Verlauf ist nicht erkennbar, was andere Benutzer gesehen haben; der Vorgang wurde abgebrochen.");

    public static readonly NoticeDef PlexAccountsUnavailable = Def("plex_accounts_unavailable",
        "Error body (scan, user refresh)", "{cause}");

    public static readonly NoticeDef PlexDeleteFailed = Def("plex_delete_failed",
        "Failure reason of a deletion item (method plex)", "{cause}");

    // ---------------------------------------------------------------- failures of plex.tv (cause of other notices)

    private const string PlexTvCall = "plex.tv failure: cause of other notices, state error of a Plex user";

    public static readonly NoticeDef PlexTvUnreachable = Def("plex_tv_unreachable", PlexTvCall,
        "plex.tv nicht erreichbar ({action}).", "action");

    public static readonly NoticeDef PlexTvTimeout = Def("plex_tv_timeout", PlexTvCall,
        "plex.tv hat nicht rechtzeitig geantwortet ({action}).", "action");

    public static readonly NoticeDef PlexTvUnauthorized = Def("plex_tv_unauthorized", PlexTvCall,
        "plex.tv lehnt die Anmeldung ab (HTTP {httpStatus}, {action}).", "httpStatus", "action");

    public static readonly NoticeDef PlexTvHttpError = Def("plex_tv_http_error", PlexTvCall,
        "plex.tv antwortete mit HTTP {httpStatus} ({action}).", "httpStatus", "action");

    public static readonly NoticeDef PlexTvBadResponse = Def("plex_tv_bad_response", PlexTvCall,
        "plex.tv lieferte eine unerwartete Antwort ({action}).", "action");

    public static readonly NoticeDef PlexTvEmptyResponse = Def("plex_tv_empty_response", PlexTvCall,
        "plex.tv lieferte eine leere Antwort ({action}).", "action");

    public static readonly NoticeDef PlexTvNoSwitchToken = Def("plex_tv_no_switch_token", PlexTvCall,
        "plex.tv lieferte beim Benutzerwechsel kein Token.");

    public static readonly NoticeDef PlexTvWatchlistError = Def("plex_tv_watchlist_error", PlexTvCall,
        "plex.tv meldet einen Fehler beim Lesen der Merkliste.");

    public static readonly NoticeDef PlexTvInvalidMachineId = Def("plex_tv_invalid_machine_id", PlexTvCall,
        "Die Server-Kennung (machineIdentifier) ist ungültig.");

    // ---------------------------------------------------------------- state of one Plex user (stateNotice)

    private const string StateWhere = "stateNotice of a Plex user; also the cause inside user_state_unreadable";

    public static readonly NoticeDef StoredPinUnreadable = Def("stored_pin_unreadable", StateWhere,
        "Gespeicherte PIN ist nicht mehr lesbar; bitte neu eingeben.");

    public static readonly NoticeDef ServerIdMissing = Def("server_id_missing", StateWhere,
        "Der Plex-Server meldet keine Server-Kennung (machineIdentifier).");

    public static readonly NoticeDef PlexUserNoTvAccount = Def("plex_user_no_tv_account", StateWhere,
        "Kein passendes plex.tv-Konto gefunden; es werden nur abgeschlossene Wiedergaben aus dem Verlauf verwendet.");

    public static readonly NoticeDef PlexSharesUnreadable = Def("plex_shares_unreadable", StateWhere,
        "Freigaben von plex.tv nicht lesbar: {cause}");

    public static readonly NoticeDef PlexUserNoShareToken = Def("plex_user_no_share_token", StateWhere,
        "plex.tv liefert für diesen Benutzer kein Zugriffstoken für diesen Server (Freigabe entfernt?).");

    public static readonly NoticeDef HomePinRequired = Def("home_pin_required", StateWhere,
        "Dieser Home-Benutzer ist mit einer PIN geschützt. Bitte die PIN eintragen.");

    public static readonly NoticeDef HomePinRejected = Def("home_pin_rejected", StateWhere,
        "plex.tv hat die gespeicherte PIN abgelehnt. Bitte die PIN prüfen.");

    public static readonly NoticeDef HomePinDemanded = Def("home_pin_demanded", StateWhere,
        "plex.tv verlangt für diesen Home-Benutzer eine PIN.");

    public static readonly NoticeDef HomeNoServerAccess = Def("home_no_server_access", StateWhere,
        "Dieser Home-Benutzer hat laut plex.tv keinen Zugriff auf diesen Server.");

    // ---------------------------------------------------------------- scan warnings (scan result, candidate)

    private const string ScanWarning = "Scan warning (warnings of the scan result)";

    public static readonly NoticeDef PlexOwnerUnresolved = Def("plex_owner_unresolved", ScanWarning,
        "Besitzerkonto konnte nicht über plex.tv bestimmt werden: {cause} Konto 1 gilt als Besitzer.");

    public static readonly NoticeDef PlexTvUsersUnavailable = Def("plex_tv_users_unavailable", ScanWarning,
        "Benutzerliste von plex.tv nicht abrufbar: {cause} Die Art der Konten (Home/Freigabe) bleibt unbekannt.");

    public static readonly NoticeDef UsersHistoryOnly = Def("users_history_only", ScanWarning,
        "Für {count} Benutzer sind nur abgeschlossene Wiedergaben aus dem Plex-Verlauf bekannt; angefangene Wiedergaben dieser Benutzer sind nicht sichtbar.",
        "count");

    public static readonly NoticeDef UsersHistoryOnlyEnableSetting = Def("users_history_only_enable_setting", ScanWarning,
        "Für {count} Benutzer sind nur abgeschlossene Wiedergaben aus dem Plex-Verlauf bekannt; angefangene Wiedergaben dieser Benutzer sind nicht sichtbar. " +
        "Genauer wird es mit „{setting}“ unter App-Administration → Prüfregeln.",
        "count", "setting");

    public static readonly NoticeDef UserStateUnreadable = Def("user_state_unreadable", ScanWarning,
        "Wiedergabestatus von „{user}“ nicht lesbar: {cause} Es wird nur der Verlauf verwendet.", "user", "accountId");

    public static readonly NoticeDef LabelsUnreadable = Def("labels_unreadable", ScanWarning,
        "Labels einiger Einträge konnten nicht gelesen werden; diese Einträge wurden zur Sicherheit nicht aufgenommen.");

    public static readonly NoticeDef WatchlistNoPlexAccount = Def("watchlist_no_plex_account", ScanWarning,
        "Merkliste von „{user}“ nicht prüfbar: kein passendes plex.tv-Konto.", "user");

    public static readonly NoticeDef WatchlistPrivate = Def("watchlist_private", ScanWarning,
        "Merkliste von „{user}“ ist privat und wird nicht berücksichtigt.", "user");

    public static readonly NoticeDef WatchlistUnreadable = Def("watchlist_unreadable", ScanWarning,
        "Merkliste von „{user}“ nicht lesbar: {cause} Bis sie wieder lesbar ist, bleiben alle Einträge geschützt.", "user");

    private const string CandidateWarning = "Warning on a candidate (warnings of the candidate)";

    public static readonly NoticeDef FilesNotMapped = Def("files_not_mapped", CandidateWarning,
        "{count} Datei(en) ohne passende Pfad-Zuordnung; Löschen über das Dateisystem würde abgelehnt.", "count");

    public static readonly NoticeDef NoPlexGuid = Def("no_plex_guid", CandidateWarning,
        "Kein Plex-GUID (alter Metadaten-Agent); der Merklisten-Schutz kann diesen Eintrag nicht erkennen.");

    // ---------------------------------------------------------------- why an item is protected or skipped (rules and re-check)

    private const string SkipWhere = "Skip reason of a deletion item and log row";

    public static readonly NoticeDef KeepLabel = Def("keep_label", SkipWhere,
        "Hat in Plex das Label „keep“ oder „no-delete“.");

    public static readonly NoticeDef Whitelisted = Def("whitelisted", SkipWhere,
        "Steht auf der Schutzliste.");

    public static readonly NoticeDef KeptDuringBatch = Variant("whitelisted", "situation", "kept_during_batch", SkipWhere,
        "Wurde während des Löschvorgangs behalten.");

    public static readonly NoticeDef OnWatchlist = Def("watchlist", SkipWhere,
        "Steht auf der Merkliste von {users}.", "users");

    public static readonly NoticeDef WatchlistUnavailable = Def("watchlist_unavailable", SkipWhere,
        "Merklisten konnten nicht vollständig gelesen werden; zur Sicherheit geschützt.");

    public static readonly NoticeDef InProgress = Def("in_progress", SkipWhere,
        "Angefangen, aber nicht zu Ende gesehen von {users}.", "users");

    public static readonly NoticeDef RecentlyViewed = Variant("recently_watched", "basis", "viewed", SkipWhere,
        "Zuletzt vor {days} Tag(en) angesehen (Schwelle {threshold} Tage).", "days", "threshold");

    public static readonly NoticeDef RecentlyAdded = Variant("recently_watched", "basis", "added", SkipWhere,
        "Erst vor {days} Tag(en) hinzugefügt (Schwelle {threshold} Tage).", "days", "threshold");

    public static readonly NoticeDef NotSeenByAll = Def("not_seen_by_all", SkipWhere,
        "Noch nicht gesehen von {users}.", "users");

    public static readonly NoticeDef NoUsers = Def("no_users", SkipWhere,
        "Kein einbezogener Benutzer vorhanden; die Regel „alle haben es gesehen“ kann nicht erfüllt werden.");

    public static readonly NoticeDef LibraryExcludedInSettings = Variant("library_excluded", "situation", "excluded_in_settings", SkipWhere,
        "Die Bibliothek „{library}“ ist von der Prüfung ausgeschlossen.", "library");

    public static readonly NoticeDef LibraryExcludedItemMoved = Variant("library_excluded", "situation", "item_moved", SkipWhere,
        "Der Eintrag liegt jetzt in der Bibliothek {library}, die von der Prüfung ausgeschlossen ist.", "library");

    public static readonly NoticeDef GoneInvalidKey = Variant("gone", "situation", "invalid_key", SkipWhere,
        "Ungültige Plex-Kennung.");

    public static readonly NoticeDef GoneMissing = Variant("gone", "situation", "missing", SkipWhere,
        "Existiert in Plex nicht mehr.");

    public static readonly NoticeDef GoneNoEpisodes = Variant("gone", "situation", "no_episodes", SkipWhere,
        "Die Serie hat in Plex keine Episoden mehr.");

    // ---------------------------------------------------------------- why deleting one item failed

    private const string FailWhere = "Failure reason of a deletion item and log row";

    public static readonly NoticeDef PlexItemChanged = Def("plex_item_changed", FailWhere,
        "Unter der Plex-Kennung {ratingKey} liegt nicht mehr derselbe Eintrag: jetzt „{nowTitle}“ ({nowType}), beim Scan „{scanTitle}“ ({scanType}). Nicht gelöscht; bitte neu scannen.",
        "ratingKey", "nowTitle", "nowType", "scanTitle", "scanType");

    public static readonly NoticeDef PlexItemChangedGuid = Variant("plex_item_changed", "guidDiffers", "true", FailWhere,
        "Unter der Plex-Kennung {ratingKey} liegt nicht mehr derselbe Eintrag: jetzt „{nowTitle}“ ({nowType}, GUID {nowGuid}), beim Scan „{scanTitle}“ ({scanType}, GUID {scanGuid}). Nicht gelöscht; bitte neu scannen.",
        "ratingKey", "nowTitle", "nowType", "nowGuid", "scanTitle", "scanType", "scanGuid");

    public static readonly NoticeDef UserStateUnavailableBatch = Variant("user_state_unavailable", "scope", "batch", FailWhere,
        "Der Wiedergabestatus von {users} ist gerade nicht lesbar. Nicht gelöscht, damit eine angefangene Wiedergabe nicht übersehen wird; bitte später erneut versuchen.",
        "users");

    public static readonly NoticeDef UserStateUnavailableItem = Variant("user_state_unavailable", "scope", "item", FailWhere,
        "Der Wiedergabestatus von „{user}“ ist gerade nicht lesbar ({causeTrim}). Nicht gelöscht, damit eine angefangene Wiedergabe nicht übersehen wird; bitte später erneut versuchen.",
        "user");

    public static readonly NoticeDef PathMappingMissing = Def("path_mapping_missing", FailWhere,
        "Löschen über das Dateisystem braucht mindestens eine Pfad-Zuordnung (Plex-Pfad → Container-Pfad). Bitte in den Einstellungen eintragen oder die Löschmethode „Plex“ wählen.");

    public static readonly NoticeDef NoMediaFiles = Def("no_media_files", FailWhere,
        "Plex meldet für diesen Eintrag keine Dateien.");

    public static readonly NoticeDef PathNotMapped = Def("path_not_mapped", FailWhere,
        "Für den Plex-Pfad „{plexPath}“ passt keine Pfad-Zuordnung. Bitte die Pfad-Zuordnungen prüfen.", "plexPath");

    public static readonly NoticeDef PathOutsideMapping = Def("path_outside_mapping", FailWhere,
        "Der Pfad „{path}“ liegt nicht innerhalb eines zugeordneten Ordners; Löschen verweigert.", "path");

    public static readonly NoticeDef FileNotFound = Def("file_not_found", FailWhere,
        "Keine der {count} Datei(en) wurde gefunden, z. B. „{path}“. Bitte die Pfad-Zuordnung prüfen.", "count", "path");

    public static readonly NoticeDef FolderUnreadablePermission = Variant("folder_unreadable", "problem", "permission", FailWhere,
        "Keine Berechtigung, den Ordner „{folder}“ zu lesen (PUID/PGID und Ordnerrechte prüfen). Nichts gelöscht.", "folder");

    public static readonly NoticeDef FolderUnreadableIo = Variant("folder_unreadable", "problem", "io", FailWhere,
        "Der Ordner „{folder}“ konnte nicht gelesen werden (E/A-Fehler). Nichts gelöscht.", "folder");

    // The German message of these two lists every failed file; params describe the first one and the total count.
    public static readonly NoticeDef FileDeleteFailedPermission = Variant("file_delete_failed", "problem", "permission", FailWhere,
        "Keine Berechtigung zum Löschen von „{file}“ (PUID/PGID und Ordnerrechte prüfen).", "file", "count");

    public static readonly NoticeDef FileDeleteFailedIo = Variant("file_delete_failed", "problem", "io", FailWhere,
        "Datei „{file}“ konnte nicht gelöscht werden (in Benutzung oder E/A-Fehler).", "file", "count");

    // ---------------------------------------------------------------- notification, update check, whitelist

    public static readonly NoticeDef DiscordWebhookInvalid = Def("discord_webhook_invalid",
        "webhookErrorNotice of the scan result; cause of discord_webhook_failed",
        "Ungültige Discord-Webhook-URL (muss mit https://discord.com/api/webhooks/ beginnen).");

    public static readonly NoticeDef DiscordHttpError = Def("discord_http_error",
        "webhookErrorNotice of the scan result; cause of discord_webhook_failed",
        "Discord antwortete mit HTTP {httpStatus}. Ist der Webhook noch gültig?", "httpStatus");

    public static readonly NoticeDef DiscordTimeout = Def("discord_timeout",
        "webhookErrorNotice of the scan result; cause of discord_webhook_failed",
        "Discord hat nicht innerhalb von {seconds} Sekunden geantwortet.", "seconds");

    public static readonly NoticeDef DiscordUnreachable = Def("discord_unreachable",
        "webhookErrorNotice of the scan result; cause of discord_webhook_failed",
        "Discord ist nicht erreichbar (Netzwerk- oder DNS-Fehler).");

    public static readonly NoticeDef DiscordWebhookFailed = Def("discord_webhook_failed",
        "Error body of the webhook test", "{cause}");

    public static readonly NoticeDef UpdateGithubHttpError = Def("update_github_http_error",
        "errorNotice of the update check",
        "GitHub antwortete mit HTTP {httpStatus}; die Update-Prüfung ist gerade nicht möglich.", "httpStatus");

    public static readonly NoticeDef UpdateGithubTimeout = Def("update_github_timeout",
        "errorNotice of the update check", "GitHub hat nicht innerhalb von {seconds} Sekunden geantwortet.", "seconds");

    public static readonly NoticeDef UpdateGithubBadResponse = Def("update_github_bad_response",
        "errorNotice of the update check", "GitHub lieferte eine unerwartete Antwort.");

    public static readonly NoticeDef UpdateGithubUnreachable = Def("update_github_unreachable",
        "errorNotice of the update check", "GitHub ist nicht erreichbar (Netzwerk- oder DNS-Fehler).");

    public static readonly NoticeDef ManualProtection = Def("manual_protection",
        "reasonNotice of a whitelist entry created by \"Behalten\" without a reason", "Manuell geschützt");

    // ---------------------------------------------------------------- error bodies that carry concrete values

    private const string ErrorBody = "Error body";

    public static readonly NoticeDef InvalidUserName = Def("invalid_user_name", ErrorBody,
        "Der Benutzername muss {min}–{max} Zeichen lang sein und darf nur Buchstaben (A–Z), Ziffern sowie . _ - enthalten.", "min", "max");

    public static readonly NoticeDef UserNameReserved = Def("user_name_reserved", ErrorBody,
        "Der Benutzername „{userName}“ ist reserviert: Unter „System“ erscheinen im Aktivitätsprotokoll die automatischen Vorgänge (Zeitplan). Bitte einen anderen Namen wählen.",
        "userName");

    public static readonly NoticeDef UserNameTaken = Def("user_name_taken", ErrorBody,
        "Den Benutzernamen „{userName}“ gibt es bereits (Groß-/Kleinschreibung zählt nicht).", "userName");

    public static readonly NoticeDef PasswordTooShort = Def("password_too_short", ErrorBody,
        "Das Passwort muss mindestens {min} Zeichen lang sein.", "min");

    public static readonly NoticeDef PasswordTooLong = Def("password_too_long", ErrorBody,
        "Das Passwort darf höchstens {max} Zeichen lang sein.", "max");

    public static readonly NoticeDef AccountLocked = Def("account_locked", ErrorBody,
        "Das Konto ist nach zu vielen Fehlversuchen vorübergehend gesperrt. Bitte in {minutes} Minute(n) erneut versuchen.", "minutes");

    public static readonly NoticeDef TooManyItems = Def("too_many_items", ErrorBody,
        "Es können höchstens {max} Einträge auf einmal gelöscht werden.", "max");

    public static readonly NoticeDef ReasonTooLong = Def("reason_too_long", ErrorBody,
        "Der Grund darf höchstens {max} Zeichen lang sein.", "max");

    public static readonly NoticeDef CandidateNotFound = Def("candidate_not_found", ErrorBody,
        "Kandidat #{id} wurde nicht gefunden.", "id");

    public static readonly NoticeDef UserNotFound = Def("user_not_found", ErrorBody,
        "Benutzer #{id} wurde nicht gefunden.", "id");

    public static readonly NoticeDef PlexUserNotFound = Def("plex_user_not_found", ErrorBody,
        "Plex-Konto {accountId} ist nicht bekannt. Bitte zuerst die Benutzerliste aktualisieren.", "accountId");

    public static readonly NoticeDef WhitelistEntryNotFound = Def("whitelist_entry_not_found", ErrorBody,
        "Schutzlisten-Eintrag #{id} wurde nicht gefunden.", "id");

    public static readonly NoticeDef ManualNotFound = Def("manual_not_found", ErrorBody,
        "Das Handbuch „{file}“ ist in dieser Installation nicht enthalten.", "file");

    public static readonly NoticeDef RequestTooLarge = Def("request_too_large", ErrorBody,
        "Die Anfrage ist zu groß (maximal {maxKb} KB).", "maxKb");

    public static readonly NoticeDef HostNotAllowed = Def("host_not_allowed", ErrorBody,
        "Zugriff über den Hostnamen „{host}“ ist nicht erlaubt (Schutz gegen DNS-Rebinding). " +
        "Trage den Namen in der Umgebungsvariable {envVar} ein (mehrere kommagetrennt), " +
        "setze ihn als öffentliche App-Adresse in den Einstellungen oder öffne die App über ihre IP-Adresse.",
        "host", "envVar");

    public static readonly NoticeDef InvalidInactivityDays = Def("invalid_inactivity_days", ErrorBody,
        "Die Inaktivitätsdauer muss zwischen {min} und {max} Tagen liegen.", "min", "max");

    public static readonly NoticeDef InvalidScanInterval = Def("invalid_scan_interval", ErrorBody,
        "Das Scan-Intervall muss zwischen {min} und {max} Tagen liegen.", "min", "max");

    public static readonly NoticeDef InvalidPlexUrlEmpty = Variant("invalid_plex_url", "problem", "empty", ErrorBody,
        "Die Plex-URL ist leer.");

    public static readonly NoticeDef InvalidPlexUrlScheme = Variant("invalid_plex_url", "problem", "scheme", ErrorBody,
        "Die Plex-URL muss mit http:// oder https:// beginnen, z. B. http://192.168.1.10:32400.");

    public static readonly NoticeDef InvalidPlexUrlParts = Variant("invalid_plex_url", "problem", "parts", ErrorBody,
        "Die Plex-URL darf keine Zugangsdaten, keine Parameter (?) und keinen Anker (#) enthalten.");

    public static readonly NoticeDef PathMappingTooMany = Variant("invalid_path_mapping", "problem", "too_many", ErrorBody,
        "Es sind höchstens {max} Pfad-Zuordnungen erlaubt.", "max");

    public static readonly NoticeDef PathMappingTooLong = Variant("invalid_path_mapping", "problem", "too_long", ErrorBody,
        "Ein Pfad in den Pfad-Zuordnungen ist zu lang (maximal {max} Zeichen).", "index", "max");

    public static readonly NoticeDef PathMappingNotAbsolute = Variant("invalid_path_mapping", "problem", "not_absolute", ErrorBody,
        "Pfad-Zuordnung „{plexPrefix}“ → „{localPrefix}“: beide Pfade müssen absolut sein (z. B. /data/movies → /media/movies).",
        "index", "plexPrefix", "localPrefix");

    public static readonly NoticeDef PathMappingRootNotAllowed = Variant("invalid_path_mapping", "problem", "root_not_allowed", ErrorBody,
        "Pfad-Zuordnung „{plexPrefix}“ → „{localPrefix}“: das Wurzelverzeichnis ist als lokaler Pfad nicht erlaubt.",
        "index", "plexPrefix", "localPrefix");
}
