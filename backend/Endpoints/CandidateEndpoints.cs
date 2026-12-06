using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Deletion;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Endpoints;

public sealed record DeleteCandidatesRequest(IReadOnlyCollection<int>? CandidateIds, bool? DryRunOverride);

public sealed record KeepCandidateRequest(string? Reason);

public static class CandidateEndpoints
{
    public static void MapCandidateEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/candidates");

        group.MapGet("", async (AppDbContext db, CancellationToken ct) =>
        {
            var items = await db.Candidates.AsNoTracking()
                .Where(c => c.Status == CandidateStatus.Pending)
                .OrderByDescending(c => c.FileSizeBytes)
                .ToListAsync(ct);
            return Results.Ok(items.Select(ToDto));
        });

        group.MapPost("/delete", async (DeleteCandidatesRequest req, DeletionService deletion, ScanCoordinator coordinator, IHostApplicationLifetime lifetime) =>
        {
            if (req.CandidateIds is null || req.CandidateIds.Count == 0)
                return ApiErrors.FieldError("candidateIds", "no_selection", "Es wurden keine Medien zum Löschen ausgewählt.");
            if (req.CandidateIds.Count > DeletionService.MaxBatchSize)
                return ApiErrors.BadRequest(Notices.TooManyItems.Create(DeletionService.MaxBatchSize), "candidateIds");

            using var lease = coordinator.EnterOrThrow(ScanCoordinator.Deletion);
            // A started batch runs to its end even if the browser goes away; only a shutdown stops it (between items).
            var result = await deletion.ExecuteAsync(req.CandidateIds, req.DryRunOverride, lifetime.ApplicationStopping);
            return Results.Ok(result);
        }).RequireAuthorization(AuthPolicies.Admin);

        group.MapPost("/{id:int}/keep", async (int id, KeepCandidateRequest? req, AppDbContext db, ActivityLogger activity, CancellationToken ct) =>
        {
            var candidate = await db.Candidates.FirstOrDefaultAsync(c => c.Id == id, ct);
            if (candidate is null)
                return ApiErrors.NotFound(Notices.CandidateNotFound.Create(id));

            var reason = req?.Reason?.Trim();
            if (reason?.Length > 200)
                return ApiErrors.BadRequest(Notices.ReasonTooLong.Create(200), "reason");

            candidate.Status = CandidateStatus.Kept;
            var entry = await db.Whitelist.FirstOrDefaultAsync(w => w.PlexRatingKey == candidate.PlexRatingKey, ct);
            if (entry is null)
            {
                db.Whitelist.Add(new WhitelistEntry
                {
                    PlexRatingKey = candidate.PlexRatingKey,
                    PlexGuid = string.IsNullOrEmpty(candidate.PlexGuid) ? null : candidate.PlexGuid,
                    Title = candidate.Title,
                    MediaType = candidate.MediaType,
                    Reason = string.IsNullOrWhiteSpace(reason) ? WhitelistEntry.ManualReason : reason,
                    CreatedAt = DateTimeOffset.UtcNow
                });
            }
            else if (string.IsNullOrEmpty(entry.PlexGuid) && !string.IsNullOrEmpty(candidate.PlexGuid))
            {
                entry.PlexGuid = candidate.PlexGuid;
            }

            activity.Add(ActivityActions.CandidateKept, candidate.Title,
                new { candidateId = candidate.Id, ratingKey = candidate.PlexRatingKey, newWhitelistEntry = entry is null });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { ok = true });
        });

        // Poster proxy by candidate id: the Plex path is looked up server-side and validated, never taken from the caller.
        group.MapGet("/{id:int}/thumb", async (int id, HttpContext http, AppDbContext db, SettingsReader reader, PlexClient plex, CancellationToken ct) =>
        {
            var thumbPath = await db.Candidates.AsNoTracking().Where(c => c.Id == id).Select(c => c.ThumbPath).FirstOrDefaultAsync(ct);
            if (thumbPath is null)
                return ApiErrors.NotFound(Notices.CandidateNotFound.Create(id));
            if (!PlexUri.IsValidThumbPath(thumbPath))
                return ApiErrors.NotFound("thumb_not_available", "Für diesen Eintrag gibt es kein Vorschaubild.");

            var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            var conn = reader.OwnerConnection(settings);
            (byte[] Bytes, string ContentType)? thumb;
            try
            {
                thumb = await plex.GetThumbAsync(conn, thumbPath, ct);
            }
            catch (PlexRequestException ex)
            {
                throw ex.ToApiException(PlexActions.LoadThumbnail);
            }

            if (thumb is null)
                return ApiErrors.NotFound("thumb_not_available", "Plex hat kein Vorschaubild geliefert (fehlt oder größer als 10 MB).");

            http.Response.Headers.CacheControl = "private, max-age=86400";
            return Results.File(thumb.Value.Bytes, thumb.Value.ContentType);
        });
    }

    private static object ToDto(MediaCandidate c) => new
    {
        c.Id,
        c.PlexRatingKey,
        c.PlexGuid,
        c.LibrarySectionId,
        c.LibraryTitle,
        c.MediaType,
        c.Title,
        c.Year,
        c.FilePath,
        c.MappedLocalPath,
        c.FileSizeBytes,
        c.AddedAt,
        c.LastViewedAt,
        c.ViewCount,
        c.DaysSinceTouched,
        c.Status,
        c.ThumbPath,
        ThumbUrl = PlexUri.IsValidThumbPath(c.ThumbPath) ? $"/api/candidates/{c.Id}/thumb" : null,
        c.DetectedAt,
        UserActivity = Parse<List<UserActivity>>(c.UserActivityJson) ?? [],
        Warnings = Notice.ListFromJson(c.WarningsJson)
    };

    private static T? Parse<T>(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json, ScannerService.JsonOptions);
        }
        catch (JsonException)
        {
            return default;
        }
    }
}
