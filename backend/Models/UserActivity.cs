namespace PlexAutoRemover.Models;

/// <summary>Activity of one Plex account on one candidate (all episodes for shows). Stored as JSON on the candidate.</summary>
public sealed class UserActivity
{
    public int AccountId { get; set; }
    public string Name { get; set; } = string.Empty;
    public DateTimeOffset? LastViewedAt { get; set; }
    public int ViewCount { get; set; }
    public bool InProgress { get; set; }

    /// <summary>"history" (completed plays from the server history) or "state" (the account's own watch state).</summary>
    public string Source { get; set; } = ActivitySources.History;
}

public static class ActivitySources
{
    public const string History = "history";
    public const string State = "state";
}
