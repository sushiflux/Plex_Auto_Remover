using PlexAutoRemover.Models;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Services.Rules;

/// <summary>Watch state of one account on one movie or episode.</summary>
public sealed record LeafState(DateTimeOffset? LastViewedAt, int ViewCount, bool InProgress)
{
    public static LeafState From(PlexMetadata m) => new(m.LastViewedAt, m.ViewCount, m.InProgress);
}

public sealed record HistoryStat(DateTimeOffset LastViewedAt, int Count);

/// <summary>Completed plays indexed by movie/episode ratingKey and account.</summary>
public sealed class HistoryIndex
{
    private readonly Dictionary<string, Dictionary<int, HistoryStat>> _byLeaf = new(StringComparer.Ordinal);
    private readonly Dictionary<int, HistoryStat> _byAccount = [];

    public static HistoryIndex Build(IEnumerable<PlexHistoryEntry> entries)
    {
        var index = new HistoryIndex();
        foreach (var e in entries)
        {
            if (!index._byLeaf.TryGetValue(e.RatingKey, out var perAccount))
                index._byLeaf[e.RatingKey] = perAccount = [];
            perAccount[e.AccountId] = Merge(perAccount.GetValueOrDefault(e.AccountId), e.ViewedAt);
            index._byAccount[e.AccountId] = Merge(index._byAccount.GetValueOrDefault(e.AccountId), e.ViewedAt);
        }
        return index;
    }

    public IReadOnlyDictionary<int, HistoryStat> Totals => _byAccount;

    public IReadOnlyCollection<int> AccountIds => _byAccount.Keys;

    public HistoryStat? For(string ratingKey, int accountId) =>
        _byLeaf.TryGetValue(ratingKey, out var perAccount) && perAccount.TryGetValue(accountId, out var stat) ? stat : null;

    private static HistoryStat Merge(HistoryStat? existing, DateTimeOffset viewedAt) =>
        existing is null
            ? new HistoryStat(viewedAt, 1)
            : new HistoryStat(viewedAt > existing.LastViewedAt ? viewedAt : existing.LastViewedAt, existing.Count + 1);
}

public static class ActivityAggregator
{
    /// <summary>
    /// Combines, per account, the history plays of all leaves with the account's own watch state where it is
    /// known: the owner's state comes from the owner-token listing (the leaves themselves), other users' state from
    /// stage 2 (<paramref name="userStates"/>). Without state, only completed plays from the history are known.
    /// </summary>
    public static List<AccountActivity> Aggregate(
        IReadOnlyList<PlexMetadata> leaves,
        HistoryIndex history,
        IReadOnlyDictionary<int, IReadOnlyDictionary<string, LeafState>> userStates,
        IReadOnlyList<PlexAccount> accounts,
        int ownerAccountId)
    {
        var result = new List<AccountActivity>(accounts.Count);
        foreach (var account in accounts)
        {
            DateTimeOffset? last = null;
            var histCount = 0;
            foreach (var leaf in leaves)
            {
                var stat = history.For(leaf.RatingKey, account.AccountId);
                if (stat is null)
                    continue;
                histCount += stat.Count;
                last = Max(last, stat.LastViewedAt);
            }

            IReadOnlyDictionary<string, LeafState>? states = null;
            if (account.AccountId == ownerAccountId)
                states = leaves.ToDictionary(l => l.RatingKey, LeafState.From, StringComparer.Ordinal);
            else if (userStates.TryGetValue(account.AccountId, out var s))
                states = s;

            var viewCount = histCount;
            var inProgress = false;
            var source = ActivitySources.History;
            if (states is not null)
            {
                source = ActivitySources.State;
                var stateCount = 0;
                foreach (var leaf in leaves)
                {
                    if (!states.TryGetValue(leaf.RatingKey, out var st))
                        continue;
                    stateCount += st.ViewCount;
                    last = Max(last, st.LastViewedAt);
                    inProgress |= st.InProgress;
                }
                viewCount = Math.Max(histCount, stateCount);
            }

            result.Add(new AccountActivity(account.AccountId, account.Name, account.Included, account.IsHidden, last, viewCount, inProgress, source));
        }
        return result;
    }

    /// <summary>What is stored on the candidate and shown in the UI: included accounts with any activity.</summary>
    public static List<UserActivity> ToStored(IEnumerable<AccountActivity> activities) =>
        activities
            .Where(a => a.Included && (a.LastViewedAt.HasValue || a.ViewCount > 0 || a.InProgress))
            .OrderByDescending(a => a.LastViewedAt)
            .Select(a => new UserActivity
            {
                AccountId = a.AccountId,
                Name = a.Name,
                LastViewedAt = a.LastViewedAt,
                ViewCount = a.ViewCount,
                InProgress = a.InProgress,
                Source = a.Source
            })
            .ToList();

    private static DateTimeOffset? Max(DateTimeOffset? a, DateTimeOffset? b) =>
        a is null ? b : b is null ? a : (a.Value > b.Value ? a : b);
}
