using PlexAutoRemover.Models;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Services;

/// <summary>Which included users have which Plex agent ids on their watchlist, read once per scan or deletion batch.</summary>
public sealed class WatchlistSnapshot
{
    private readonly Dictionary<string, List<string>> _byAgentId = new(StringComparer.Ordinal);

    /// <summary>At least one watchlist failed for a transient reason; "not on a watchlist" cannot be trusted.</summary>
    public bool Unknown { get; set; }

    public List<Notice> Warnings { get; } = [];

    public void Add(string userName, IEnumerable<string> agentIds)
    {
        foreach (var id in agentIds)
        {
            if (!_byAgentId.TryGetValue(id, out var names))
                _byAgentId[id] = names = [];
            if (!names.Contains(userName))
                names.Add(userName);
        }
    }

    public IReadOnlyList<string> WatchlistedBy(string? guid)
    {
        var id = PlexTvClient.PlexAgentId(guid);
        return id is not null && _byAgentId.TryGetValue(id, out var names) ? names : [];
    }
}

public sealed class WatchlistService(PlexTvClient plexTv)
{
    public async Task<WatchlistSnapshot> LoadAsync(PlexServerConnection owner, AccountSnapshot accounts, CancellationToken ct)
    {
        var snapshot = new WatchlistSnapshot();
        foreach (var account in accounts.Audience)
        {
            var name = PlexAccountService.DisplayName(account);
            try
            {
                if (account.AccountId == accounts.OwnerAccountId)
                {
                    snapshot.Add(name, await plexTv.GetOwnerWatchlistAsync(owner.Token, owner.ClientIdentifier, ct));
                    continue;
                }

                if (string.IsNullOrEmpty(account.PlexTvUuid))
                {
                    snapshot.Warnings.Add(Notices.WatchlistNoPlexAccount.Create(name));
                    continue;
                }

                var ids = await plexTv.GetUserWatchlistAsync(owner.Token, owner.ClientIdentifier, account.PlexTvUuid, ct);
                if (ids is null)
                    snapshot.Warnings.Add(Notices.WatchlistPrivate.Create(name));
                else
                    snapshot.Add(name, ids);
            }
            catch (Exception ex) when (ex is PlexTvException or System.Text.Json.JsonException)
            {
                var cause = ex is PlexTvException tv ? tv.Notice : Notices.PlexTvBadResponse.Create(PlexActions.PlexTvReadUserWatchlist);
                snapshot.Unknown = true;
                snapshot.Warnings.Add(Notices.WatchlistUnreadable.WithCause(cause, name));
            }
        }
        return snapshot;
    }
}
