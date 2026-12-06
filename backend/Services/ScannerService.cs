using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Services.Plex;
using PlexAutoRemover.Services.Rules;

namespace PlexAutoRemover.Services;

public sealed class ScanSummary
{
    public int CandidateCount { get; init; }
    public long TotalBytes { get; init; }
    public DateTimeOffset ScannedAt { get; init; }
    public bool WebhookSent { get; init; }

    /// <summary>German text of the failed Discord notification; <see cref="WebhookErrorNotice"/> has code and params.</summary>
    public string? WebhookError => WebhookErrorNotice?.Message;

    public Notice? WebhookErrorNotice { get; init; }

    /// <summary>Non-fatal problems of this scan, each with code and params (see the notice table in API.md).</summary>
    public IReadOnlyList<Notice> Warnings { get; init; } = [];

    /// <summary>Included, non-hidden accounts whose activity protected media in this scan.</summary>
    public int UsersConsidered { get; init; }
}

/// <summary>
/// Builds the candidate list. Callers must hold the <see cref="ScanCoordinator"/> lock. Reading the playback history
/// is mandatory; per-user state (stage 2) and watchlists are optional and only add warnings when they fail.
/// </summary>
public sealed class ScannerService(
    AppDbContext db,
    PlexClient plex,
    PlexAccountService accountService,
    WatchlistService watchlistService,
    SettingsReader settingsReader,
    DiscordWebhookService webhookService,
    ILogger<ScannerService> logger)
{
    internal static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<ScanSummary> RunScanAsync(bool sendNotification, CancellationToken ct = default)
    {
        var settings = await db.Settings.OrderBy(x => x.Id).FirstAsync(ct);
        var owner = settingsReader.OwnerConnection(settings);
        var rules = SettingsReader.Rules(settings);
        var excluded = SettingsReader.ExcludedLibraries(settings);
        var whitelist = await db.Whitelist.ToListAsync(ct);
        var warnings = new List<Notice>();
        var now = DateTimeOffset.UtcNow;

        IReadOnlyList<PlexLibrarySection> libraries;
        try
        {
            libraries = await plex.GetLibrariesAsync(owner, ct);
        }
        catch (PlexRequestException ex)
        {
            throw ex.ToApiException(PlexActions.ReadLibraries);
        }
        var scanned = libraries.Where(l => !excluded.Contains(l.Key, StringComparer.OrdinalIgnoreCase)).ToList();

        var history = HistoryIndex.Build(await plex.GetHistoryAsync(owner, null, ct));
        var accounts = await accountService.RefreshAsync(owner, history, warnings, ct);

        var tokens = await accountService.ResolveUserTokensAsync(owner, accounts, settings.PerUserStateEnabled, ct);
        var userStates = settings.PerUserStateEnabled
            ? await accountService.ReadUserStatesAsync(owner, accounts, tokens, scanned, warnings, ct)
            : new Dictionary<int, IReadOnlyDictionary<string, LeafState>>();

        var historyOnly = accounts.Audience.Count(a => a.AccountId != accounts.OwnerAccountId && !userStates.ContainsKey(a.AccountId));
        if (historyOnly > 0)
        {
            // Without the per-user setting the notice names it, so the UI can point at the control that makes it more exact.
            warnings.Add(settings.PerUserStateEnabled
                ? Notices.UsersHistoryOnly.Create(historyOnly)
                : Notices.UsersHistoryOnlyEnableSetting.Create(historyOnly, SettingLabels.PerUserState));
        }

        WatchlistSnapshot? watchlist = null;
        if (settings.WatchlistProtection)
        {
            watchlist = await watchlistService.LoadAsync(owner, accounts, ct);
            warnings.AddRange(watchlist.Warnings);
        }

        var context = new EvaluationContext
        {
            Settings = settings,
            Now = now,
            Accounts = accounts,
            WhitelistedKeys = whitelist.Select(w => w.PlexRatingKey).ToHashSet(StringComparer.Ordinal),
            WhitelistedGuids = whitelist.Where(w => !string.IsNullOrEmpty(w.PlexGuid)).Select(w => w.PlexGuid!).ToHashSet(StringComparer.Ordinal),
            Watchlist = watchlist
        };

        var candidates = new List<MediaCandidate>();
        var ownerLeaves = new List<PlexMetadata>();
        var labelLookupFailed = false;

        foreach (var lib in scanned)
        {
            var labelsInUse = await SectionHasKeepLabelAsync(owner, lib, ct);
            List<(PlexMetadata Item, IReadOnlyList<PlexMetadata> Leaves)> entries;
            try
            {
                if (lib.Type == "movie")
                {
                    var movies = await plex.GetSectionItemsAsync(owner, lib.Key, 1, ct);
                    entries = movies.Select(m => (m, (IReadOnlyList<PlexMetadata>)[m])).ToList();
                }
                else
                {
                    var shows = await plex.GetSectionItemsAsync(owner, lib.Key, 2, ct);
                    // One paged episode listing per library instead of one allLeaves call per show.
                    var episodes = (await plex.GetSectionItemsAsync(owner, lib.Key, 4, ct))
                        .Where(e => e.GrandparentRatingKey.Length > 0)
                        .GroupBy(e => e.GrandparentRatingKey, StringComparer.Ordinal)
                        .ToDictionary(g => g.Key, g => (IReadOnlyList<PlexMetadata>)g.ToList(), StringComparer.Ordinal);
                    entries = shows
                        .Where(s => episodes.ContainsKey(s.RatingKey))
                        .Select(s => (s, episodes[s.RatingKey]))
                        .ToList();
                }
            }
            catch (PlexRequestException ex)
            {
                throw ex.ToApiException(PlexAction.ReadLibrary(lib.Title));
            }

            foreach (var (item, leaves) in entries)
            {
                ownerLeaves.AddRange(leaves);
                BackfillWhitelistGuid(whitelist, item);

                var (result, activities) = context.Evaluate(item, leaves, history, userStates);
                if (!result.Qualifies)
                    continue;

                // List responses do not reliably carry labels (the API spec does not document Label there), so
                // qualifying items are re-read in full whenever the section uses a keep label at all.
                if (labelsInUse && !item.HasKeepLabel)
                {
                    try
                    {
                        var full = await plex.GetMetadataAsync(owner, item.RatingKey, ct);
                        if (full is null || full.HasKeepLabel)
                            continue;
                    }
                    catch (PlexRequestException)
                    {
                        labelLookupFailed = true;
                        continue; // unknown labels: keep it out of the list rather than risk a protected item
                    }
                }

                candidates.Add(BuildCandidate(lib, item, leaves, result, activities, settings, rules, watchlist));
            }
        }

        if (labelLookupFailed)
            warnings.Add(Notices.LabelsUnreadable.Create());

        UpdateAccountTotals(accounts, history, userStates, ownerLeaves);

        // Replace previous open results with the fresh scan.
        var stale = await db.Candidates
            .Where(c => c.Status == CandidateStatus.Pending || c.Status == CandidateStatus.Skipped || c.Status == CandidateStatus.Gone)
            .ToListAsync(ct);
        db.Candidates.RemoveRange(stale);
        db.Candidates.AddRange(candidates);

        settings.LastScanAt = now;
        settings.NextScanAt = now.AddDays(Math.Max(1, settings.ScanIntervalDays));
        await db.SaveChangesAsync(ct);

        var totalBytes = candidates.Sum(c => c.FileSizeBytes);
        var webhookSent = false;
        Notice? webhookError = null;
        if (sendNotification && candidates.Count > 0 && !string.IsNullOrWhiteSpace(settings.DiscordWebhookUrlProtected))
        {
            (webhookSent, webhookError) = await webhookService.SendScanNotificationAsync(
                settingsReader.DiscordWebhookUrl(settings), candidates.Count, totalBytes, settings.AppPublicUrl, settings.NotificationLanguage, ct);
        }

        logger.LogInformation("Scan abgeschlossen: {Count} Kandidaten, {Warnings} Hinweise, {Users} Benutzer berücksichtigt.",
            candidates.Count, warnings.Count, accounts.Audience.Count());

        return new ScanSummary
        {
            CandidateCount = candidates.Count,
            TotalBytes = totalBytes,
            ScannedAt = now,
            WebhookSent = webhookSent,
            WebhookErrorNotice = webhookError,
            Warnings = warnings,
            UsersConsidered = accounts.Audience.Count()
        };
    }

    private async Task<bool> SectionHasKeepLabelAsync(PlexServerConnection owner, PlexLibrarySection lib, CancellationToken ct)
    {
        try
        {
            var labels = await plex.GetSectionLabelsAsync(owner, lib.Key, ct);
            return labels.Any(l => PlexMetadata.KeepLabels.Contains(l, StringComparer.OrdinalIgnoreCase));
        }
        catch (PlexRequestException)
        {
            return true; // unknown: check every qualifying item individually
        }
    }

    private static void BackfillWhitelistGuid(List<WhitelistEntry> whitelist, PlexMetadata item)
    {
        if (item.Guid.Length == 0)
            return;
        foreach (var entry in whitelist)
        {
            if (string.IsNullOrEmpty(entry.PlexGuid) && entry.PlexRatingKey == item.RatingKey)
                entry.PlexGuid = item.Guid;
        }
    }

    private static MediaCandidate BuildCandidate(
        PlexLibrarySection lib, PlexMetadata item, IReadOnlyList<PlexMetadata> leaves, RuleResult result,
        IReadOnlyList<AccountActivity> activities, AppSettings settings, IReadOnlyList<PathMappingRule> rules, WatchlistSnapshot? watchlist)
    {
        var files = leaves.SelectMany(l => l.Parts).ToList();
        var firstFile = files.FirstOrDefault()?.File ?? string.Empty;
        var warnings = new List<Notice>();

        if (settings.DeletionMethod == DeletionMethods.FileSystem)
        {
            var unmapped = files.Count(f => PathMappingService.MapToLocalPath(f.File, rules) is null);
            if (unmapped > 0)
                warnings.Add(Notices.FilesNotMapped.Create(unmapped));
        }
        if (watchlist is not null && PlexTvClient.PlexAgentId(item.Guid) is null)
            warnings.Add(Notices.NoPlexGuid.Create());

        return new MediaCandidate
        {
            PlexRatingKey = item.RatingKey,
            PlexGuid = item.Guid,
            LibrarySectionId = lib.Key,
            LibraryTitle = lib.Title,
            MediaType = lib.Type == "show" ? "show" : "movie",
            Title = item.Title,
            Year = item.Year,
            FilePath = firstFile,
            MappedLocalPath = PathMappingService.MapToLocalPath(firstFile, rules) ?? string.Empty,
            FileSizeBytes = files.Sum(f => f.Size),
            AddedAt = item.AddedAt,
            LastViewedAt = result.LastViewedAt,
            ViewCount = result.ViewCount,
            DaysSinceTouched = result.DaysSinceTouched,
            Status = CandidateStatus.Pending,
            ThumbPath = item.ThumbPath,
            DetectedAt = DateTimeOffset.UtcNow,
            UserActivityJson = JsonSerializer.Serialize(ActivityAggregator.ToStored(activities), JsonOptions),
            WarningsJson = Notice.ListToJson(warnings)
        };
    }

    /// <summary>Last activity and play count per account over everything scanned (history plus known state).</summary>
    private static void UpdateAccountTotals(
        AccountSnapshot accounts, HistoryIndex history,
        IReadOnlyDictionary<int, IReadOnlyDictionary<string, LeafState>> userStates, IReadOnlyList<PlexMetadata> ownerLeaves)
    {
        foreach (var account in accounts.Accounts)
        {
            IEnumerable<LeafState> states = account.AccountId == accounts.OwnerAccountId
                ? ownerLeaves.Select(LeafState.From)
                : userStates.TryGetValue(account.AccountId, out var s) ? s.Values : [];

            DateTimeOffset? last = history.Totals.GetValueOrDefault(account.AccountId)?.LastViewedAt;
            var stateViews = 0;
            foreach (var st in states)
            {
                stateViews += st.ViewCount;
                if (st.LastViewedAt is { } v && (last is null || v > last))
                    last = v;
            }

            account.LastActivityAt = last;
            account.ViewCount = Math.Max(account.ViewCount, stateViews);
        }
    }
}
