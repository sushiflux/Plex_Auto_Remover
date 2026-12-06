using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Endpoints;

/// <summary>
/// PUT body. Secrets: an empty or missing token/webhook keeps the stored value; <see cref="ClearDiscordWebhook"/>
/// removes the webhook. Fields added after v2026.11.2 are nullable so an older client leaves them unchanged.
/// </summary>
public sealed record UpdateSettingsRequest(
    string? PlexUrl,
    string? PlexToken,
    int InactivityDays,
    int ScanIntervalDays,
    bool DryRun,
    bool AutoDeleteOnScan,
    bool DeleteEmptyFolders,
    string? DiscordWebhookUrl,
    bool? ClearDiscordWebhook,
    string? AppPublicUrl,
    List<PathMappingRule>? PathMappings,
    List<string>? ExcludedLibraries,
    string? UpdateChannel,
    string? DeletionMethod,
    string? ProtectionRule,
    bool? ProtectInProgress,
    bool? PerUserStateEnabled,
    bool? WatchlistProtection,
    string? NotificationLanguage);

public sealed record TestPlexRequest(string? PlexUrl, string? PlexToken);

public sealed record TestWebhookRequest(string? DiscordWebhookUrl);

public static class SettingsEndpoints
{
    public static void MapSettingsEndpoints(this RouteGroupBuilder api)
    {
        // Settings hold the Plex connection, deletion rules and secrets: admin only, including reading.
        var group = api.MapGroup("/settings").RequireAuthorization(AuthPolicies.Admin);

        group.MapGet("", async (AppDbContext db, SettingsReader reader, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            return Results.Ok(new
            {
                plexUrl = s.PlexUrl,
                hasPlexToken = !string.IsNullOrWhiteSpace(s.PlexTokenProtected),
                inactivityDays = s.InactivityDays,
                scanIntervalDays = s.ScanIntervalDays,
                dryRun = s.DryRun,
                autoDeleteOnScan = s.AutoDeleteOnScan,
                deleteEmptyFolders = s.DeleteEmptyFolders,
                discordWebhookConfigured = !string.IsNullOrWhiteSpace(s.DiscordWebhookUrlProtected),
                appPublicUrl = s.AppPublicUrl,
                pathMappings = SettingsReader.Rules(s),
                excludedLibraries = SettingsReader.ExcludedLibraries(s),
                updateChannel = s.UpdateChannel,
                lastScanAt = s.LastScanAt,
                nextScanAt = s.NextScanAt,
                deletionMethod = s.DeletionMethod,
                protectionRule = s.ProtectionRule,
                protectInProgress = s.ProtectInProgress,
                perUserStateEnabled = s.PerUserStateEnabled,
                watchlistProtection = s.WatchlistProtection,
                notificationLanguage = s.NotificationLanguage
            });
        });

        group.MapPut("", async (UpdateSettingsRequest req, AppDbContext db, SecretProtector secrets, HostAllowlist hosts, ActivityLogger activity, CancellationToken ct) =>
        {
            if (Validate(req) is { } invalid)
                return invalid;

            var s = await db.Settings.OrderBy(x => x.Id).FirstAsync(ct);
            var before = Snapshot(s);

            // The stored owner token only ever goes to the server it was entered for (same rule as test-plex): a new
            // scheme, host or port needs the token typed in again, otherwise anyone with an admin session could
            // redirect the owner's plex.tv token (and through it every user's server token) to a host of their choice.
            var newUrl = req.PlexUrl?.Trim();
            var hasNewToken = !string.IsNullOrWhiteSpace(req.PlexToken);
            if (!string.IsNullOrWhiteSpace(newUrl) && !hasNewToken && !string.IsNullOrWhiteSpace(s.PlexTokenProtected) && !SameOrigin(newUrl, s.PlexUrl))
                return ApiErrors.FieldError("plexToken", "plex_token_required",
                    "Neue Plex-Adresse: Bitte das Plex-Token erneut eintragen.");

            if (newUrl is not null)
                s.PlexUrl = newUrl;
            if (hasNewToken)
                s.PlexTokenProtected = secrets.Protect(req.PlexToken!.Trim());

            var intervalChanged = s.ScanIntervalDays != req.ScanIntervalDays;
            s.InactivityDays = req.InactivityDays;
            s.ScanIntervalDays = req.ScanIntervalDays;
            s.DryRun = req.DryRun;
            s.AutoDeleteOnScan = req.AutoDeleteOnScan;
            s.DeleteEmptyFolders = req.DeleteEmptyFolders;

            if (req.ClearDiscordWebhook == true)
                s.DiscordWebhookUrlProtected = string.Empty;
            else if (!string.IsNullOrWhiteSpace(req.DiscordWebhookUrl))
                s.DiscordWebhookUrlProtected = secrets.Protect(req.DiscordWebhookUrl.Trim());

            s.AppPublicUrl = req.AppPublicUrl?.Trim() ?? string.Empty;
            s.PathMappingsJson = JsonSerializer.Serialize((req.PathMappings ?? [])
                .Where(r => !string.IsNullOrWhiteSpace(r.PlexPrefix) || !string.IsNullOrWhiteSpace(r.LocalPrefix))
                .Select(r => new PathMappingRule { PlexPrefix = (r.PlexPrefix ?? string.Empty).Trim(), LocalPrefix = (r.LocalPrefix ?? string.Empty).Trim() })
                .ToList());
            s.ExcludedLibrariesJson = JsonSerializer.Serialize((req.ExcludedLibraries ?? []).Select(x => x.Trim()).Distinct().ToList());
            s.UpdateChannel = req.UpdateChannel is "beta" or "nightly" ? req.UpdateChannel : "release";

            if (req.DeletionMethod is not null) s.DeletionMethod = req.DeletionMethod;
            if (req.ProtectionRule is not null) s.ProtectionRule = req.ProtectionRule;
            if (req.ProtectInProgress is { } pip) s.ProtectInProgress = pip;
            if (req.PerUserStateEnabled is { } pus) s.PerUserStateEnabled = pus;
            if (req.WatchlistProtection is { } wp) s.WatchlistProtection = wp;
            if (req.NotificationLanguage is not null) s.NotificationLanguage = req.NotificationLanguage;

            if (intervalChanged || s.NextScanAt is null)
                s.NextScanAt = ComputeNextScan(s.LastScanAt, s.ScanIntervalDays, DateTimeOffset.UtcNow);

            // Names of changed keys only; secrets are reported as changed, never with a value.
            var after = Snapshot(s);
            var changed = after.Where(kv => before[kv.Key] != kv.Value).Select(kv => kv.Key).ToList();
            if (changed.Count > 0)
                activity.Add(ActivityActions.SettingsChanged, "settings", new { keys = changed });

            await db.SaveChangesAsync(ct);
            hosts.SetPublicUrl(s.AppPublicUrl);
            return Results.Ok(new { ok = true, nextScanAt = s.NextScanAt });
        });

        group.MapPost("/test-plex", async (TestPlexRequest req, AppDbContext db, SettingsReader reader, PlexClient plex, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            var url = string.IsNullOrWhiteSpace(req.PlexUrl) ? s.PlexUrl : req.PlexUrl.Trim();
            string token;
            if (!string.IsNullOrWhiteSpace(req.PlexToken))
            {
                token = req.PlexToken.Trim();
            }
            else
            {
                // The stored token only ever goes to the stored server; a different URL needs the token typed in again.
                if (!SameServer(url, s.PlexUrl))
                    return ApiErrors.FieldError("plexToken", "plex_token_required",
                        "Für eine geänderte Plex-URL muss das Plex-Token erneut eingegeben werden.");
                if (string.IsNullOrWhiteSpace(s.PlexTokenProtected))
                    return ApiErrors.FieldError("plexToken", "plex_not_configured", "Es ist kein Plex-Token eingetragen.");
                token = reader.OwnerConnection(s).Token;
            }

            if (PlexUri.CheckServerUrl(url, out _) is { } badUrl)
                return ApiErrors.BadRequest(badUrl, "plexUrl");
            var conn = PlexClient.CreateConnection(url, token, s.PlexClientIdentifier);
            PlexServerInfo info;
            try
            {
                info = await plex.GetServerInfoAsync(conn, ct);
            }
            catch (PlexRequestException ex)
            {
                // A refused token points at the token input, an unreachable server at the address.
                throw ex.ToApiException(PlexActions.TestConnection, field: ex.Kind switch
                {
                    PlexFailureKind.Unauthorized => "plexToken",
                    PlexFailureKind.Unreachable or PlexFailureKind.Timeout => "plexUrl",
                    _ => null
                });
            }

            return Results.Ok(new
            {
                success = true,
                serverName = info.FriendlyName ?? "Plex Media Server",
                version = info.Version,
                platform = info.Platform,
                machineIdentifier = info.MachineIdentifier,
                allowMediaDeletion = info.AllowMediaDeletion
            });
        });

        group.MapPost("/test-webhook", async (TestWebhookRequest req, AppDbContext db, SettingsReader reader, DiscordWebhookService webhook, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            var url = string.IsNullOrWhiteSpace(req.DiscordWebhookUrl) ? reader.DiscordWebhookUrl(s) : req.DiscordWebhookUrl.Trim();
            if (string.IsNullOrWhiteSpace(url))
                return ApiErrors.FieldError("discordWebhookUrl", "discord_webhook_missing", "Es ist keine Discord-Webhook-URL eingetragen.");

            var (ok, err) = await webhook.SendScanNotificationAsync(url, 3, 18_500_000_000, s.AppPublicUrl, s.NotificationLanguage, ct);
            if (ok)
                return Results.Ok(new { ok = true });
            // Only a refused URL points at the input; a Discord outage or a timeout is not the user's typing.
            return ApiErrors.BadRequest(
                Notices.DiscordWebhookFailed.WithCause(err ?? Notice.Legacy("Discord-Test fehlgeschlagen.")),
                err?.Code == Notices.DiscordWebhookInvalid.Code ? "discordWebhookUrl" : null);
        });

        group.MapGet("/libraries", async (AppDbContext db, SettingsReader reader, PlexClient plex, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            if (!reader.IsPlexConfigured(s))
                return Results.Ok(Array.Empty<object>());

            try
            {
                var libs = await plex.GetLibrariesAsync(reader.OwnerConnection(s), ct);
                return Results.Ok(libs.Select(l => new { key = l.Key, title = l.Title, type = l.Type }));
            }
            catch (PlexRequestException ex)
            {
                throw ex.ToApiException(PlexActions.ReadLibraries);
            }
        });
    }

    /// <summary>Comparable view of every user-editable setting. Secret columns are compared but never logged.</summary>
    private static Dictionary<string, string> Snapshot(AppSettings s) => new()
    {
        ["plexUrl"] = s.PlexUrl,
        ["plexToken"] = s.PlexTokenProtected,
        ["inactivityDays"] = s.InactivityDays.ToString(System.Globalization.CultureInfo.InvariantCulture),
        ["scanIntervalDays"] = s.ScanIntervalDays.ToString(System.Globalization.CultureInfo.InvariantCulture),
        ["dryRun"] = s.DryRun.ToString(),
        ["autoDeleteOnScan"] = s.AutoDeleteOnScan.ToString(),
        ["deleteEmptyFolders"] = s.DeleteEmptyFolders.ToString(),
        ["discordWebhookUrl"] = s.DiscordWebhookUrlProtected,
        ["appPublicUrl"] = s.AppPublicUrl,
        ["pathMappings"] = s.PathMappingsJson,
        ["excludedLibraries"] = s.ExcludedLibrariesJson,
        ["updateChannel"] = s.UpdateChannel,
        ["deletionMethod"] = s.DeletionMethod,
        ["protectionRule"] = s.ProtectionRule,
        ["protectInProgress"] = s.ProtectInProgress.ToString(),
        ["perUserStateEnabled"] = s.PerUserStateEnabled.ToString(),
        ["watchlistProtection"] = s.WatchlistProtection.ToString(),
        ["notificationLanguage"] = s.NotificationLanguage
    };

    /// <summary>Next run after an interval change: one interval after the last scan, but not in the past.</summary>
    public static DateTimeOffset ComputeNextScan(DateTimeOffset? lastScanAt, int intervalDays, DateTimeOffset now)
    {
        var next = (lastScanAt ?? now).AddDays(Math.Max(1, intervalDays));
        return next < now ? now : next;
    }

    private static bool SameServer(string? a, string? b) =>
        PlexUri.TryParseServerUrl(a, out var ua, out _) && PlexUri.TryParseServerUrl(b, out var ub, out _) && ua == ub;

    /// <summary>Same scheme, host and port; the path may differ (the token is sent to the same origin either way).</summary>
    internal static bool SameOrigin(string? a, string? b) =>
        PlexUri.TryParseServerUrl(a, out var ua, out _) && PlexUri.TryParseServerUrl(b, out var ub, out _) &&
        string.Equals(ua.Scheme, ub.Scheme, StringComparison.OrdinalIgnoreCase) &&
        string.Equals(ua.IdnHost, ub.IdnHost, StringComparison.OrdinalIgnoreCase) &&
        ua.Port == ub.Port;

    private static IResult? Validate(UpdateSettingsRequest req)
    {
        // Every error names the request property it belongs to (field), so the UI can mark that input.
        if (req.InactivityDays is < 1 or > 3650)
            return ApiErrors.BadRequest(Notices.InvalidInactivityDays.Create(1, 3650), "inactivityDays");
        if (req.ScanIntervalDays is < 1 or > 365)
            return ApiErrors.BadRequest(Notices.InvalidScanInterval.Create(1, 365), "scanIntervalDays");

        if (!string.IsNullOrWhiteSpace(req.PlexUrl) && PlexUri.CheckServerUrl(req.PlexUrl, out _) is { } plexUrlProblem)
            return ApiErrors.BadRequest(plexUrlProblem, "plexUrl");
        if (req.PlexToken?.Length > 200)
            return ApiErrors.FieldError("plexToken", "invalid_plex_token", "Das Plex-Token ist zu lang.");

        if (!string.IsNullOrWhiteSpace(req.AppPublicUrl) && !IsValidPublicUrl(req.AppPublicUrl))
            return ApiErrors.FieldError("appPublicUrl", "invalid_public_url",
                "Die öffentliche App-Adresse muss leer sein oder mit http:// bzw. https:// beginnen, z. B. http://tower.local:8080.");

        if (req.ClearDiscordWebhook != true && !string.IsNullOrWhiteSpace(req.DiscordWebhookUrl) &&
            !DiscordWebhookService.IsValidDiscordWebhookUrl(req.DiscordWebhookUrl.Trim()))
            return ApiErrors.FieldError("discordWebhookUrl", "invalid_discord_webhook", "Die Discord-Webhook-URL muss mit https://discord.com/api/webhooks/ beginnen.");

        if (PathMappingService.Validate(req.PathMappings ?? []) is { } mappingProblem)
            return ApiErrors.BadRequest(mappingProblem, "pathMappings");

        if (req.ExcludedLibraries is { } excluded && (excluded.Count > 500 || excluded.Any(x => x is null || x.Length > 50)))
            return ApiErrors.FieldError("excludedLibraries", "invalid_excluded_libraries", "Die Liste der ausgeschlossenen Bibliotheken ist ungültig.");

        if (req.DeletionMethod is not null && !DeletionMethods.IsValid(req.DeletionMethod))
            return ApiErrors.FieldError("deletionMethod", "invalid_deletion_method", "Die Löschmethode muss „plex“ oder „filesystem“ sein.");
        if (req.ProtectionRule is not null && !ProtectionRules.IsValid(req.ProtectionRule))
            return ApiErrors.FieldError("protectionRule", "invalid_protection_rule", "Die Schutzregel muss „any“ oder „allSeen“ sein.");
        if (req.NotificationLanguage is not null && req.NotificationLanguage is not ("de" or "en"))
            return ApiErrors.FieldError("notificationLanguage", "invalid_notification_language", "Die Sprache der Benachrichtigung muss „de“ oder „en“ sein.");

        return null;
    }

    private static bool IsValidPublicUrl(string url) =>
        url.Length <= 500 &&
        Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri) &&
        (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
        !string.IsNullOrEmpty(uri.Host) &&
        string.IsNullOrEmpty(uri.UserInfo);
}
