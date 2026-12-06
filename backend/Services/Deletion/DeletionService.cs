using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services.Plex;
using PlexAutoRemover.Services.Rules;

namespace PlexAutoRemover.Services.Deletion;

/// <summary>
/// An item that could not be deleted. <see cref="Code"/> is stable, <see cref="Message"/> is German text,
/// <see cref="Params"/> holds the concrete values (see the notice table in API.md) and <see cref="Cause"/> the failure behind it.
/// </summary>
public sealed record DeletionError(
    int CandidateId, string Title, string Code, string Message, IReadOnlyDictionary<string, string> Params,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Notice? Cause)
{
    public static DeletionError From(int candidateId, string title, Notice notice) =>
        new(candidateId, title, notice.Code ?? "internal_error", notice.Message, notice.Params, notice.Cause);
}

/// <summary>An item that no longer qualified at re-validation. Same shape as <see cref="DeletionError"/>.</summary>
public sealed record DeletionSkip(
    int CandidateId, string Title, string Code, string Message, IReadOnlyDictionary<string, string> Params,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Notice? Cause)
{
    public static DeletionSkip From(int candidateId, string title, Notice notice) =>
        new(candidateId, title, notice.Code ?? "internal_error", notice.Message, notice.Params, notice.Cause);
}

public sealed class DeletionBatchResult
{
    public int SucceededCount { get; init; }
    public int FailedCount { get; init; }
    public int SkippedCount { get; init; }
    public long FreedBytes { get; init; }
    public bool WasDryRun { get; init; }
    public IReadOnlyList<DeletionError> Errors { get; init; } = [];
    public IReadOnlyList<DeletionSkip> Skipped { get; init; } = [];
}

/// <summary>
/// Deletes confirmed candidates. Every item is re-checked against fresh Plex data right before it is deleted; an
/// item that no longer qualifies is skipped with its reason. Callers must hold the <see cref="ScanCoordinator"/> lock.
/// The outcome of every item is saved as soon as it is known, so an abort later in the batch never loses the record of
/// what was already deleted.
/// </summary>
public sealed class DeletionService(
    AppDbContext db,
    PlexClient plex,
    PlexAccountService accountService,
    WatchlistService watchlistService,
    SettingsReader settingsReader,
    IFileSystemOps fileSystem,
    ActivityLogger activity,
    ILogger<DeletionService> logger)
{
    public const int MaxBatchSize = 1000;

    public const string LibraryExcluded = "library_excluded";
    public const string ItemChanged = "plex_item_changed";
    public const string UserStateUnavailable = "user_state_unavailable";

    public async Task<DeletionBatchResult> ExecuteAsync(IReadOnlyCollection<int> candidateIds, bool? dryRunOverride, CancellationToken ct = default)
    {
        var settings = await db.Settings.OrderBy(x => x.Id).FirstAsync(ct);
        var owner = settingsReader.OwnerConnection(settings);
        var isDryRun = dryRunOverride ?? settings.DryRun;
        _actor = activity.CurrentActor;
        var method = DeletionMethods.IsValid(settings.DeletionMethod) ? settings.DeletionMethod : DeletionMethods.Plex;
        var rules = SettingsReader.Rules(settings);
        var excluded = SettingsReader.ExcludedLibraries(settings).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var ids = candidateIds.Distinct().ToList();
        var candidates = await db.Candidates
            .Where(c => ids.Contains(c.Id) && c.Status == CandidateStatus.Pending)
            .OrderBy(c => c.Id)
            .ToListAsync(ct);
        if (candidates.Count == 0)
            return new DeletionBatchResult { WasDryRun = isDryRun };

        // Without the account table (fresh upgrade, or never scanned) the owner's and everybody else's activity
        // would silently count for nothing; the re-check would then pass everything old enough.
        var accounts = await accountService.LoadAsync(ct);
        if (accounts.Accounts.Count == 0 || !accounts.OwnerKnown)
        {
            throw new ApiException(StatusCodes.Status409Conflict, "scan_required",
                "Vor dem Löschen ist ein neuer Scan nötig: Die Plex-Benutzerkonten (auch das des Server-Besitzers) sind noch nicht bekannt, " +
                "zum Beispiel nach einer Aktualisierung der App. Bitte zuerst „Jetzt scannen“ ausführen.");
        }

        if (!isDryRun && method == DeletionMethods.Plex)
            await EnsureMediaDeletionAllowedAsync(owner, ct);

        IReadOnlyList<string> libraryLocations = [];
        if (method == DeletionMethods.FileSystem)
        {
            try
            {
                libraryLocations = (await plex.GetLibrariesAsync(owner, ct)).SelectMany(l => l.Locations).ToList();
            }
            catch (PlexRequestException ex)
            {
                throw ex.ToApiException(PlexActions.ReadLibraryFolders);
            }
        }

        var context = await BuildContextAsync(owner, settings, accounts, ct);
        var unavailable = new HashSet<int>();
        var tokens = await accountService.ResolveUserTokensAsync(owner, context.Accounts, settings.PerUserStateEnabled, unavailable, ct);
        // With in-progress protection on, an unreadable user state must not turn into "not in progress".
        var stateRequired = settings.PerUserStateEnabled && settings.ProtectInProgress;
        var unavailableUsers = stateRequired
            ? context.Accounts.Audience.Where(a => unavailable.Contains(a.AccountId)).ToList()
            : [];

        var now = DateTimeOffset.UtcNow;
        var errors = new List<DeletionError>();
        var skipped = new List<DeletionSkip>();
        var touchedSections = new HashSet<string>(StringComparer.Ordinal);
        var succeeded = 0;
        long freed = 0;

        void Fail(MediaCandidate candidate, Notice notice, long size)
        {
            errors.Add(DeletionError.From(candidate.Id, candidate.Title, notice));
            AddLog(candidate, DeletionOutcomes.Failed, method, isDryRun, notice, size, now);
        }

        void Skip(MediaCandidate candidate, Notice notice, string? newStatus)
        {
            if (newStatus is not null)
            {
                candidate.Status = newStatus;
                candidate.StatusReason = notice.Message;
            }
            skipped.Add(DeletionSkip.From(candidate.Id, candidate.Title, notice));
            AddLog(candidate, DeletionOutcomes.Skipped, method, isDryRun, notice, candidate.FileSizeBytes, now);
            logger.LogInformation("Übersprungen: {Title} ({Reason})", candidate.Title, notice.Code);
        }

        try
        {
            foreach (var candidate in candidates)
            {
                ct.ThrowIfCancellationRequested();

                if (excluded.Contains(candidate.LibrarySectionId))
                {
                    Skip(candidate, ExcludedNotice(candidate), CandidateStatus.Skipped);
                }
                else if (unavailableUsers.Count > 0)
                {
                    Fail(candidate, UnavailableNotice(unavailableUsers), candidate.FileSizeBytes);
                }
                else
                {
                    var check = await RevalidateAsync(owner, candidate, context, tokens, excluded, stateRequired, ct);
                    if (check.Error is { } err)
                        Fail(candidate, err, candidate.FileSizeBytes);
                    else if (!check.Qualifies)
                        Skip(candidate, check.Skip!, check.Gone ? CandidateStatus.Gone : CandidateStatus.Skipped);
                    else if (await KeptMeanwhileAsync(candidate, ct) is { } kept)
                        Skip(candidate, kept.Notice, kept.NewStatus);
                    else
                        await DeleteOneAsync(candidate, check.Parts);
                }

                // Saved per item, never cancelled: what happened to this item must be on record even if the batch
                // stops at the next one (Plex gone, shutdown, unexpected error).
                await db.SaveChangesAsync(CancellationToken.None);
            }
        }
        finally
        {
            // Plex removes items deleted through its API itself; after direct file deletion it must rescan.
            if (!isDryRun && method == DeletionMethods.FileSystem)
                await RefreshSectionsAsync(owner, touchedSections);
        }

        return new DeletionBatchResult
        {
            SucceededCount = succeeded,
            FailedCount = errors.Count,
            SkippedCount = skipped.Count,
            FreedBytes = freed,
            WasDryRun = isDryRun,
            Errors = errors,
            Skipped = skipped
        };

        async Task DeleteOneAsync(MediaCandidate candidate, IReadOnlyList<PlexMediaPart> parts)
        {
            var size = parts.Sum(p => p.Size);
            var outcome = method == DeletionMethods.Plex
                ? await DeleteViaPlexAsync(owner, candidate, isDryRun)
                : DeleteViaFileSystem(parts, rules, libraryLocations, settings.DeleteEmptyFolders, isDryRun);

            if (outcome is { } failure)
            {
                Fail(candidate, failure, size);
                return;
            }

            succeeded++;
            freed += size;
            if (isDryRun)
            {
                AddLog(candidate, DeletionOutcomes.DryRun, method, true, null, size, now);
                return;
            }

            candidate.Status = CandidateStatus.Deleted;
            touchedSections.Add(candidate.LibrarySectionId);
            AddLog(candidate, DeletionOutcomes.Deleted, method, false, null, size, now);
            logger.LogInformation("Gelöscht ({Method}): {Title}", method, candidate.Title);
        }
    }

    private async Task RefreshSectionsAsync(PlexServerConnection owner, IEnumerable<string> sections)
    {
        foreach (var section in sections.Where(PlexUri.IsValidNumericId))
        {
            try
            {
                await plex.RefreshSectionAsync(owner, section, CancellationToken.None);
            }
            catch (PlexRequestException ex)
            {
                logger.LogWarning("Plex-Aktualisierung der Bibliothek {Section} fehlgeschlagen: {Kind} {Status}", section, ex.Kind, ex.StatusCode);
            }
        }
    }

    /// <summary>
    /// "Keep" is open to viewers and does not wait for the deletion lock, so the candidate row and the whitelist are
    /// read again right before the item is deleted (the batch may run for minutes).
    /// </summary>
    private async Task<(Notice Notice, string? NewStatus)?> KeptMeanwhileAsync(MediaCandidate candidate, CancellationToken ct)
    {
        var status = await db.Candidates.AsNoTracking().Where(c => c.Id == candidate.Id).Select(c => c.Status).FirstOrDefaultAsync(ct);
        if (status != CandidateStatus.Pending)
            return (Notices.KeptDuringBatch.Create(), null); // leave the row as the other request wrote it

        var guid = candidate.PlexGuid;
        var listed = await db.Whitelist.AsNoTracking()
            .AnyAsync(w => w.PlexRatingKey == candidate.PlexRatingKey || (guid != "" && w.PlexGuid == guid), ct);
        return listed ? (Notices.Whitelisted.Create(), CandidateStatus.Skipped) : null;
    }

    private static Notice ExcludedNotice(MediaCandidate c) =>
        Notices.LibraryExcludedInSettings.Create(c.LibraryTitle.Length > 0 ? c.LibraryTitle : c.LibrarySectionId);

    /// <summary>
    /// Batch-level refusal: the params name the users, the German message also carries each user's error text (the
    /// params cannot express a different cause per user; the Plex users tab shows them in the UI language).
    /// </summary>
    private static Notice UnavailableNotice(IReadOnlyList<PlexAccount> users)
    {
        var names = string.Join(", ", users.Select(PlexAccountService.DisplayName));
        var detailed = string.Join(", ", users.Select(a =>
            $"„{PlexAccountService.DisplayName(a)}“" + (string.IsNullOrWhiteSpace(a.StateError) ? "" : $" ({a.StateError.TrimEnd('.')})")));
        return Notices.UserStateUnavailableBatch.Build(null,
            $"Der Wiedergabestatus von {detailed} ist gerade nicht lesbar. Nicht gelöscht, damit eine angefangene Wiedergabe nicht übersehen wird; bitte später erneut versuchen.",
            null, names);
    }

    private async Task EnsureMediaDeletionAllowedAsync(PlexServerConnection owner, CancellationToken ct)
    {
        PlexServerInfo info;
        try
        {
            info = await plex.GetServerInfoAsync(owner, ct);
        }
        catch (PlexRequestException ex)
        {
            throw ex.ToApiException("Servereinstellungen lesen");
        }

        if (info.AllowMediaDeletion != true)
        {
            throw new ApiException(StatusCodes.Status409Conflict, "plex_media_deletion_disabled",
                "Plex erlaubt das Löschen von Medien nicht. Bitte in Plex unter Einstellungen → Bibliothek die Option " +
                "„Löschen von Medien erlauben“ aktivieren oder in den Einstellungen dieser App die Löschmethode „Dateisystem“ wählen.");
        }
    }

    private async Task<EvaluationContext> BuildContextAsync(PlexServerConnection owner, AppSettings settings, AccountSnapshot accounts, CancellationToken ct)
    {
        var whitelist = await db.Whitelist.AsNoTracking().ToListAsync(ct);
        var watchlist = settings.WatchlistProtection ? await watchlistService.LoadAsync(owner, accounts, ct) : null;
        return new EvaluationContext
        {
            Settings = settings,
            Now = DateTimeOffset.UtcNow,
            Accounts = accounts,
            WhitelistedKeys = whitelist.Select(w => w.PlexRatingKey).ToHashSet(StringComparer.Ordinal),
            WhitelistedGuids = whitelist.Where(w => !string.IsNullOrEmpty(w.PlexGuid)).Select(w => w.PlexGuid!).ToHashSet(StringComparer.Ordinal),
            Watchlist = watchlist
        };
    }

    private sealed record Revalidation(
        bool Qualifies,
        bool Gone,
        Notice? Skip,
        IReadOnlyList<PlexMediaPart> Parts,
        Notice? Error);

    private static Revalidation Failed(Notice error) => new(false, false, null, [], error);

    /// <summary>
    /// The ratingKey must still name the item the admin confirmed: ratingKeys are per server, so after a server change
    /// or re-import they can point at something else (possibly a whole show). Returns a German description of the
    /// difference (<c>plex_item_changed</c>), or null when GUID (if stored), type and title still match.
    /// </summary>
    internal static Notice? IdentityMismatch(MediaCandidate candidate, PlexMetadata item)
    {
        var expectedType = candidate.MediaType == "show" ? "show" : "movie";
        var sameGuid = string.IsNullOrEmpty(candidate.PlexGuid) || string.Equals(candidate.PlexGuid, item.Guid, StringComparison.Ordinal);
        var sameType = string.Equals(item.Type, expectedType, StringComparison.Ordinal);
        var sameTitle = string.Equals(candidate.Title.Trim(), item.Title.Trim(), StringComparison.OrdinalIgnoreCase);
        if (sameGuid && sameType && sameTitle)
            return null;

        static string Kind(string type) => type switch { "" => "unknown", _ => type };
        return sameGuid
            ? Notices.PlexItemChanged.Create(candidate.PlexRatingKey, item.Title, Kind(item.Type), candidate.Title, Kind(expectedType))
            : Notices.PlexItemChangedGuid.Create(candidate.PlexRatingKey, item.Title, Kind(item.Type), item.Guid,
                candidate.Title, Kind(expectedType), candidate.PlexGuid);
    }

    /// <summary>Fresh metadata, fresh history and fresh per-user state for this one item, then the same rules as the scan.</summary>
    private async Task<Revalidation> RevalidateAsync(
        PlexServerConnection owner, MediaCandidate candidate, EvaluationContext context,
        IReadOnlyDictionary<int, string> tokens, IReadOnlySet<string> excluded, bool stateRequired, CancellationToken ct)
    {
        if (!PlexUri.IsValidNumericId(candidate.PlexRatingKey))
            return new Revalidation(false, true, Notices.GoneInvalidKey.Create(), [], null);

        try
        {
            var item = await plex.GetMetadataAsync(owner, candidate.PlexRatingKey, ct);
            if (item is null)
                return new Revalidation(false, true, Notices.GoneMissing.Create(), [], null);
            if (IdentityMismatch(candidate, item) is { } mismatch)
                return Failed(mismatch);
            if (item.LibrarySectionId.Length > 0 && excluded.Contains(item.LibrarySectionId))
                return new Revalidation(false, false, Notices.LibraryExcludedItemMoved.Create(item.LibrarySectionId), [], null);

            var isShow = candidate.MediaType == "show";
            IReadOnlyList<PlexMetadata> leaves = isShow ? await plex.GetLeavesAsync(owner, candidate.PlexRatingKey, ct) : [item];
            if (isShow && leaves.Count == 0)
                return new Revalidation(false, true, Notices.GoneNoEpisodes.Create(), [], null);

            var history = HistoryIndex.Build(await plex.GetHistoryAsync(owner, candidate.PlexRatingKey, ct));

            var userStates = new Dictionary<int, IReadOnlyDictionary<string, LeafState>>();
            foreach (var (accountId, token) in tokens)
            {
                try
                {
                    var userConn = owner.WithToken(token);
                    IReadOnlyList<PlexMetadata> userLeaves = isShow
                        ? await plex.GetLeavesAsync(userConn, candidate.PlexRatingKey, ct)
                        : (await plex.GetMetadataAsync(userConn, candidate.PlexRatingKey, ct)) is { } m ? [m] : [];
                    userStates[accountId] = userLeaves.ToDictionary(l => l.RatingKey, LeafState.From, StringComparer.Ordinal);
                }
                catch (PlexRequestException ex) when (stateRequired)
                {
                    var account = context.Accounts.Accounts.FirstOrDefault(a => a.AccountId == accountId);
                    var name = account is null ? $"Konto {accountId}" : PlexAccountService.DisplayName(account);
                    return Failed(Notices.UserStateUnavailableItem.WithCause(ex.ToNotice(PlexActions.CheckUserStateBeforeDelete), name));
                }
                catch (PlexRequestException)
                {
                    // In-progress protection is off: that user's history still counts, their partial plays do not matter.
                }
            }

            var (result, _) = context.Evaluate(item, leaves, history, userStates);
            var parts = leaves.SelectMany(l => l.Parts).ToList();
            return result.Qualifies
                ? new Revalidation(true, false, null, parts, null)
                : new Revalidation(false, false, result.Notice, parts, null);
        }
        catch (ApiException ex)
        {
            return Failed(ex.Notice);
        }
        catch (PlexRequestException ex)
        {
            return Failed(ex.ToNotice(PlexActions.RecheckItemBeforeDelete));
        }
    }

    private async Task<Notice?> DeleteViaPlexAsync(PlexServerConnection owner, MediaCandidate candidate, bool dryRun)
    {
        if (dryRun)
            return null;
        try
        {
            // Not cancellable once started: an aborted DELETE would leave it unknown whether Plex removed the item.
            await plex.DeleteMetadataAsync(owner, candidate.PlexRatingKey, CancellationToken.None);
            return null;
        }
        catch (PlexRequestException ex)
        {
            return Notices.PlexDeleteFailed.WithCause(ex.ToNotice(PlexActions.DeleteItem));
        }
    }

    private Notice? DeleteViaFileSystem(
        IReadOnlyList<PlexMediaPart> parts, IReadOnlyList<PathMappingRule> rules, IReadOnlyList<string> libraryLocations,
        bool pruneFolders, bool dryRun)
    {
        PlanResult plan;
        try
        {
            plan = DeletionPlanner.Plan(parts.Select(p => p.File).ToList(), rules, libraryLocations, pruneFolders,
                fileSystem, PathMappingService.PlatformComparison);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Listing the folder for sidecars failed; nothing was deleted yet.
            var folder = parts.Count > 0 ? PathMappingService.Parent(PathMappingService.MapToLocalPath(parts[0].File, rules) ?? parts[0].File) : null;
            return (ex is UnauthorizedAccessException ? Notices.FolderUnreadablePermission : Notices.FolderUnreadableIo).Create(folder);
        }
        if (!plan.Ok)
            return plan.Error;
        if (dryRun)
            return null;

        var exec = DeletionPlanner.Execute(plan.Plan!, fileSystem);
        return exec.ToNotice();
    }

    /// <summary>Who started this batch: the signed-in user, or System for the scheduler.</summary>
    private Actor _actor = Actor.System;

    private void AddLog(MediaCandidate c, string outcome, string method, bool dryRun, Notice? notice, long size, DateTimeOffset now)
    {
        var reasonCode = notice?.Code;
        var hasReason = outcome is DeletionOutcomes.Failed or DeletionOutcomes.Skipped;
        activity.Add(ActivityActions.Deletion, c.Title,
            new { candidateId = c.Id, ratingKey = c.PlexRatingKey, outcome, method, reason = reasonCode, sizeBytes = size }, _actor);
        db.DeletionLogs.Add(new DeletionLog
        {
            PlexRatingKey = c.PlexRatingKey,
            Title = c.Title,
            MediaType = c.MediaType,
            FilePath = string.IsNullOrEmpty(c.MappedLocalPath) ? c.FilePath : c.MappedLocalPath,
            FileSizeBytes = size,
            WasDryRun = dryRun,
            Succeeded = outcome is DeletionOutcomes.Deleted or DeletionOutcomes.DryRun,
            // Reason always holds the stable code; the German text of failed and skipped rows goes to ErrorMessage and
            // the structured form (params, cause) to NoticeJson.
            ErrorMessage = hasReason ? notice?.Message : null,
            NoticeJson = hasReason ? notice?.ToJson() : null,
            ExecutedAt = now,
            Outcome = outcome,
            Method = method,
            Reason = reasonCode,
            TriggeredByUserId = _actor.UserId,
            TriggeredBy = _actor.UserName
        });
    }
}
