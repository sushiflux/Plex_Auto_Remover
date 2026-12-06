using PlexAutoRemover.Models;

namespace PlexAutoRemover.Services.Rules;

/// <summary>Activity of one account on one item, aggregated over all its files/episodes.</summary>
public sealed record AccountActivity(
    int AccountId,
    string Name,
    bool Included,
    bool Hidden,
    DateTimeOffset? LastViewedAt,
    int ViewCount,
    bool InProgress,
    string Source);

public sealed record RuleInput
{
    public required DateTimeOffset Now { get; init; }
    public required int InactivityDays { get; init; }
    public string ProtectionRule { get; init; } = ProtectionRules.Any;
    public bool ProtectInProgress { get; init; } = true;
    public bool WatchlistProtection { get; init; }

    /// <summary>Newest "added" time of the item or any of its episodes; a fresh episode protects its show.</summary>
    public required DateTimeOffset AddedAt { get; init; }

    public bool HasKeepLabel { get; init; }
    public bool IsWhitelisted { get; init; }

    /// <summary>Names of users whose watchlist holds the item.</summary>
    public IReadOnlyList<string> WatchlistedBy { get; init; } = [];

    /// <summary>At least one watchlist could not be read for a transient reason, so "not on a watchlist" is unknown.</summary>
    public bool WatchlistUnknown { get; init; }

    public IReadOnlyList<AccountActivity> Activities { get; init; } = [];
}

/// <summary>Outcome of the rules. <see cref="Notice"/> says why an item is protected (null when it qualifies).</summary>
public sealed record RuleResult(
    bool Qualifies,
    Notice? Notice,
    int DaysSinceTouched,
    DateTimeOffset LastTouchedAt,
    DateTimeOffset? LastViewedAt,
    int ViewCount)
{
    public string? ReasonCode => Notice?.Code;

    /// <summary>German text of <see cref="Notice"/>.</summary>
    public string? Reason => Notice?.Message;
}

/// <summary>Decides whether an item is a deletion candidate. Pure; used by the scan and by the re-check before deleting.</summary>
public static class CandidateRules
{
    public const string KeepLabel = "keep_label";
    public const string Whitelisted = "whitelisted";
    public const string OnWatchlist = "watchlist";
    public const string WatchlistUnavailable = "watchlist_unavailable";
    public const string InProgress = "in_progress";
    public const string RecentlyTouched = "recently_watched";
    public const string NotSeenByAll = "not_seen_by_all";
    public const string NoUsers = "no_users";

    public static RuleResult Evaluate(RuleInput input)
    {
        var considered = input.Activities.Where(a => a.Included).ToList();
        DateTimeOffset? lastViewed = null;
        foreach (var a in considered)
        {
            if (a.LastViewedAt is { } v && (lastViewed is null || v > lastViewed.Value))
                lastViewed = v;
        }

        var lastTouched = lastViewed.HasValue && lastViewed.Value > input.AddedAt ? lastViewed.Value : input.AddedAt;
        var days = (int)Math.Floor((input.Now - lastTouched).TotalDays);
        var viewCount = considered.Sum(a => a.ViewCount);

        RuleResult No(Notice notice) => new(false, notice, days, lastTouched, lastViewed, viewCount);

        if (input.HasKeepLabel)
            return No(Notices.KeepLabel.Create());
        if (input.IsWhitelisted)
            return No(Notices.Whitelisted.Create());
        if (input.WatchlistProtection && input.WatchlistedBy.Count > 0)
            return No(Notices.OnWatchlist.Create(string.Join(", ", input.WatchlistedBy)));
        if (input.WatchlistProtection && input.WatchlistUnknown)
            return No(Notices.WatchlistUnavailable.Create());

        if (input.ProtectInProgress)
        {
            var started = considered.Where(a => a.InProgress).Select(a => DisplayName(a)).ToList();
            if (started.Count > 0)
                return No(Notices.InProgress.Create(string.Join(", ", started)));
        }

        var threshold = Math.Max(1, input.InactivityDays);
        if (days < threshold)
            return No((lastViewed.HasValue && lastViewed.Value >= input.AddedAt ? Notices.RecentlyViewed : Notices.RecentlyAdded)
                .Create(Math.Max(0, days), threshold));

        if (input.ProtectionRule == ProtectionRules.AllSeen)
        {
            var audience = considered.Where(a => !a.Hidden).ToList();
            if (audience.Count == 0)
                return No(Notices.NoUsers.Create());

            var notSeen = audience.Where(a => a.ViewCount <= 0).Select(a => DisplayName(a)).ToList();
            if (notSeen.Count > 0)
                return No(Notices.NotSeenByAll.Create(string.Join(", ", notSeen)));
        }

        return new RuleResult(true, null, days, lastTouched, lastViewed, viewCount);
    }

    private static string DisplayName(AccountActivity a) =>
        string.IsNullOrWhiteSpace(a.Name) ? $"Konto {a.AccountId}" : a.Name;
}
