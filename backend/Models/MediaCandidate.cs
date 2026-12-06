namespace PlexAutoRemover.Models;

public sealed class MediaCandidate
{
    public int Id { get; set; }
    public string PlexRatingKey { get; set; } = string.Empty;

    /// <summary>Plex GUID (e.g. plex://movie/...), stable across a ratingKey change.</summary>
    public string PlexGuid { get; set; } = string.Empty;

    public string LibrarySectionId { get; set; } = string.Empty;
    public string LibraryTitle { get; set; } = string.Empty;
    public string MediaType { get; set; } = "movie"; // "movie" | "show"
    public string Title { get; set; } = string.Empty;
    public int? Year { get; set; }
    public string FilePath { get; set; } = string.Empty;
    public string MappedLocalPath { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public DateTimeOffset AddedAt { get; set; }
    public DateTimeOffset? LastViewedAt { get; set; }
    public int ViewCount { get; set; }
    public int DaysSinceTouched { get; set; }
    public string Status { get; set; } = CandidateStatus.Pending;

    /// <summary>Why the candidate left the pending state without being deleted (re-validation result).</summary>
    public string? StatusReason { get; set; }

    public string ThumbPath { get; set; } = string.Empty;
    public DateTimeOffset DetectedAt { get; set; }

    /// <summary>JSON array of <see cref="UserActivity"/>.</summary>
    public string UserActivityJson { get; set; } = "[]";

    /// <summary>
    /// JSON array of <see cref="PlexAutoRemover.Services.Notice"/> objects (code, message, params). Rows written before
    /// codes existed hold plain German strings; <c>Notice.ListFromJson</c> reads both.
    /// </summary>
    public string WarningsJson { get; set; } = "[]";
}

public static class CandidateStatus
{
    public const string Pending = "pending";
    public const string Kept = "kept";
    public const string Deleted = "deleted";

    /// <summary>No longer qualified when re-checked right before deletion.</summary>
    public const string Skipped = "skipped";

    /// <summary>The item no longer exists in Plex.</summary>
    public const string Gone = "gone";
}
