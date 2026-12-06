namespace PlexAutoRemover.Models;

public sealed class DeletionLog
{
    public int Id { get; set; }
    public string PlexRatingKey { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string MediaType { get; set; } = "movie";
    public string FilePath { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public bool WasDryRun { get; set; }
    public bool Succeeded { get; set; }
    public string? ErrorMessage { get; set; }
    public DateTimeOffset ExecutedAt { get; set; }

    /// <summary>"deleted" | "dryRun" | "failed" | "skipped", see <see cref="DeletionOutcomes"/>.</summary>
    public string Outcome { get; set; } = DeletionOutcomes.Deleted;

    /// <summary>"plex" | "filesystem".</summary>
    public string Method { get; set; } = DeletionMethods.FileSystem;

    /// <summary>Stable skip or error code; the matching German text is in <see cref="ErrorMessage"/>.</summary>
    public string? Reason { get; set; }

    /// <summary>
    /// The skip or failure as a <see cref="PlexAutoRemover.Services.Notice"/> in JSON (params, cause). Null on rows
    /// written before codes had params; those only have <see cref="Reason"/> and <see cref="ErrorMessage"/>.
    /// </summary>
    public string? NoticeJson { get; set; }

    /// <summary>App user who started the deletion; null for the scheduler and for rows from before user management.</summary>
    public int? TriggeredByUserId { get; set; }

    /// <summary>User name at the time, "System" for the scheduler; null for rows from before user management.</summary>
    public string? TriggeredBy { get; set; }
}

public static class DeletionOutcomes
{
    public const string Deleted = "deleted";
    public const string DryRun = "dryRun";
    public const string Failed = "failed";
    public const string Skipped = "skipped";
}
