using PlexAutoRemover.Models;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Services.Rules;

/// <summary>Everything the rules need besides the item itself; built once per scan or deletion batch.</summary>
public sealed class EvaluationContext
{
    public required AppSettings Settings { get; init; }
    public required DateTimeOffset Now { get; init; }
    public required AccountSnapshot Accounts { get; init; }
    public required HashSet<string> WhitelistedKeys { get; init; }
    public required HashSet<string> WhitelistedGuids { get; init; }
    public WatchlistSnapshot? Watchlist { get; init; }

    public bool IsWhitelisted(string ratingKey, string? guid) =>
        WhitelistedKeys.Contains(ratingKey) || (!string.IsNullOrEmpty(guid) && WhitelistedGuids.Contains(guid));

    /// <summary>Evaluates one movie (leaves = the movie) or show (leaves = its episodes).</summary>
    public (RuleResult Result, List<AccountActivity> Activities) Evaluate(
        PlexMetadata item,
        IReadOnlyList<PlexMetadata> leaves,
        HistoryIndex history,
        IReadOnlyDictionary<int, IReadOnlyDictionary<string, LeafState>> userStates)
    {
        // Accounts that only appear in this history still count (scan: already added by RefreshAsync, so a no-op).
        var accounts = Accounts.WithHistoryAccounts(history);
        var activities = ActivityAggregator.Aggregate(leaves, history, userStates, accounts.Accounts, accounts.OwnerAccountId);
        var addedAt = leaves.Select(l => l.AddedAt).Append(item.AddedAt).Max();
        var input = new RuleInput
        {
            Now = Now,
            InactivityDays = Settings.InactivityDays,
            ProtectionRule = Settings.ProtectionRule,
            ProtectInProgress = Settings.ProtectInProgress,
            WatchlistProtection = Settings.WatchlistProtection,
            AddedAt = addedAt,
            HasKeepLabel = item.HasKeepLabel,
            IsWhitelisted = IsWhitelisted(item.RatingKey, item.Guid),
            WatchlistedBy = Watchlist?.WatchlistedBy(item.Guid) ?? [],
            WatchlistUnknown = Watchlist?.Unknown ?? false,
            Activities = activities
        };
        return (CandidateRules.Evaluate(input), activities);
    }
}
