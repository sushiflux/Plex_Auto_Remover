using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services.Plex;
using PlexAutoRemover.Services.Rules;

namespace PlexAutoRemover.Services;

public sealed class AccountSnapshot
{
    public required List<PlexAccount> Accounts { get; init; }
    public required int OwnerAccountId { get; init; }

    /// <summary>Included accounts that are not hidden placeholders.</summary>
    public IEnumerable<PlexAccount> Audience => Accounts.Where(a => a.Included && !a.IsHidden);

    /// <summary>True when the table holds a row marked as the server owner (written by every scan and user refresh).</summary>
    public bool OwnerKnown => Accounts.Any(a => a.Kind == PlexAccountKinds.Owner && a.AccountId == OwnerAccountId);

    private HashSet<int>? _ids;

    /// <summary>
    /// The snapshot plus every account id of <paramref name="history"/> that has no row yet, as an included account
    /// (the same rows the scan's <see cref="PlexAccountService.RefreshAsync"/> would create). Without this, a play by
    /// a user who joined after the last scan would not count when the item is re-checked before deletion. The added
    /// accounts are not tracked by the database context and are never saved.
    /// </summary>
    public AccountSnapshot WithHistoryAccounts(HistoryIndex history)
    {
        _ids ??= Accounts.Select(a => a.AccountId).ToHashSet();
        List<PlexAccount>? added = null;
        foreach (var id in history.AccountIds)
        {
            if (id <= 0 || _ids.Contains(id))
                continue;
            var totals = history.Totals.GetValueOrDefault(id);
            (added ??= []).Add(new PlexAccount
            {
                AccountId = id,
                Included = true,
                Kind = PlexAccountKinds.Unknown,
                StateStatus = PlexAccountStateStatus.NotChecked,
                LastActivityAt = totals?.LastViewedAt,
                ViewCount = totals?.Count ?? 0
            });
        }

        return added is null
            ? this
            : new AccountSnapshot { Accounts = [.. Accounts, .. added.OrderBy(a => a.AccountId)], OwnerAccountId = OwnerAccountId };
    }
}

/// <summary>Keeps the PlexAccounts table in sync and obtains per-user server tokens for stage 2.</summary>
public sealed class PlexAccountService(
    AppDbContext db,
    PlexClient plex,
    PlexTvClient plexTv,
    SecretProtector secrets,
    ILogger<PlexAccountService> logger)
{
    /// <summary>
    /// Reads /accounts (mandatory) and plex.tv users (optional), upserts the table and returns the tracked rows.
    /// Accounts that only appear in the history are added as "unknown".
    /// </summary>
    public async Task<AccountSnapshot> RefreshAsync(PlexServerConnection owner, HistoryIndex history, List<Notice> warnings, CancellationToken ct)
    {
        IReadOnlyList<PlexLocalAccount> local;
        try
        {
            local = await plex.GetAccountsAsync(owner, ct);
        }
        catch (PlexRequestException ex)
        {
            throw ex.ToApiException(PlexActions.ReadAccounts, Notices.PlexAccountsUnavailable);
        }

        PlexTvOwner? ownerTv = null;
        try
        {
            ownerTv = await plexTv.GetOwnerAsync(owner.Token, owner.ClientIdentifier, ct);
        }
        catch (PlexTvException ex)
        {
            warnings.Add(Notices.PlexOwnerUnresolved.WithCause(ex.Notice));
        }

        IReadOnlyList<PlexTvUser>? tvUsers = null;
        try
        {
            tvUsers = await plexTv.GetUsersAsync(owner.Token, owner.ClientIdentifier, ct);
        }
        catch (PlexTvException ex)
        {
            warnings.Add(Notices.PlexTvUsersUnavailable.WithCause(ex.Notice));
        }

        var ownerId = DetermineOwnerAccountId(local, ownerTv);
        var existing = await db.PlexAccounts.ToDictionaryAsync(a => a.AccountId, ct);
        var now = DateTimeOffset.UtcNow;

        var ids = local.Select(a => a.Id).Concat(history.AccountIds).Where(id => id > 0).Distinct().ToList();
        foreach (var id in ids)
        {
            if (!existing.TryGetValue(id, out var account))
            {
                account = new PlexAccount { AccountId = id, Included = true, StateStatus = PlexAccountStateStatus.NotChecked };
                db.PlexAccounts.Add(account);
                existing[id] = account;
            }

            var localName = local.FirstOrDefault(a => a.Id == id)?.Name ?? string.Empty;
            ApplyPlexTvMatch(account, id == ownerId, localName, ownerTv, tvUsers);

            var totals = history.Totals.GetValueOrDefault(id);
            account.LastActivityAt = totals?.LastViewedAt;
            account.ViewCount = totals?.Count ?? 0;
            account.UpdatedAt = now;
        }

        await db.SaveChangesAsync(ct);
        return new AccountSnapshot { Accounts = existing.Values.OrderBy(a => a.AccountId).ToList(), OwnerAccountId = ownerId };
    }

    /// <summary>Snapshot from the database without contacting Plex (used before deletions).</summary>
    public async Task<AccountSnapshot> LoadAsync(CancellationToken ct)
    {
        var accounts = await db.PlexAccounts.OrderBy(a => a.AccountId).ToListAsync(ct);
        var owner = accounts.FirstOrDefault(a => a.Kind == PlexAccountKinds.Owner)?.AccountId ?? 1;
        return new AccountSnapshot { Accounts = accounts, OwnerAccountId = owner };
    }

    /// <summary>
    /// The owner is the local account whose name equals the plex.tv username (as Maintainerr matches it). Fallback is
    /// account id 1: on the one server inspected, id 1 was the owner and every other id belonged to someone else.
    /// That is an observation, not documented behaviour.
    /// </summary>
    public static int DetermineOwnerAccountId(IReadOnlyList<PlexLocalAccount> local, PlexTvOwner? ownerTv)
    {
        if (ownerTv is not null)
        {
            var match = local.FirstOrDefault(a => a.Name.Length > 0 &&
                (string.Equals(a.Name, ownerTv.Username, StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(a.Name, ownerTv.Title, StringComparison.OrdinalIgnoreCase)));
            if (match is not null)
                return match.Id;
        }

        if (local.Any(a => a.Id == 1) || local.Count == 0)
            return 1;
        return local.Min(a => a.Id);
    }

    /// <summary>
    /// Matches a local account to a plex.tv user: by id first (Maintainerr assumes local id == plex.tv id), then by
    /// name. Whether the ids always agree could not be verified, so the chosen way is recorded in PlexTvMatch.
    /// </summary>
    internal static void ApplyPlexTvMatch(PlexAccount account, bool isOwner, string localName, PlexTvOwner? ownerTv, IReadOnlyList<PlexTvUser>? tvUsers)
    {
        if (localName.Length > 0)
            account.Name = localName;

        if (isOwner)
        {
            account.Kind = PlexAccountKinds.Owner;
            account.PlexTvMatch = "owner";
            if (ownerTv is not null)
            {
                account.PlexTvUserId = ownerTv.Id;
                account.PlexTvUuid = ownerTv.Uuid;
                if (account.Name.Length == 0)
                    account.Name = ownerTv.Username.Length > 0 ? ownerTv.Username : ownerTv.Title;
            }
            account.SetState(PlexAccountStateStatus.Ok);
            return;
        }

        if (account.Kind == PlexAccountKinds.Owner)
            account.Kind = PlexAccountKinds.Unknown; // the owner moved to another local id

        if (tvUsers is null)
            return; // plex.tv unavailable: keep what the last successful refresh found

        var tv = tvUsers.FirstOrDefault(u => u.Id == account.AccountId);
        var how = "id";
        if (tv is null && account.Name.Length > 0)
        {
            tv = tvUsers.FirstOrDefault(u =>
                string.Equals(u.Username, account.Name, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(u.Title, account.Name, StringComparison.OrdinalIgnoreCase));
            how = "name";
        }

        if (tv is null)
        {
            account.Kind = PlexAccountKinds.Unknown;
            account.PlexTvMatch = null;
            account.PlexTvUserId = null;
            account.PlexTvUuid = null;
            account.PinProtected = false;
            return;
        }

        account.Kind = tv.Home ? PlexAccountKinds.Home : PlexAccountKinds.Shared;
        account.PlexTvMatch = how;
        account.PlexTvUserId = tv.Id;
        account.PlexTvUuid = tv.Uuid;
        account.PinProtected = tv.Protected;
        if (account.Name.Length == 0)
            account.Name = tv.Username.Length > 0 ? tv.Username : tv.Title;
    }

    /// <summary>
    /// Stage 2: server tokens of the other included users, fetched fresh and never stored. Shared users get theirs
    /// from shared_servers; Home users without one are switched to via plex.tv (with their PIN), then their token for
    /// this server is read from their resource list. Updates StateStatus/StateError on the tracked accounts.
    /// </summary>
    public Task<Dictionary<int, string>> ResolveUserTokensAsync(PlexServerConnection owner, AccountSnapshot snapshot, bool enabled, CancellationToken ct) =>
        ResolveUserTokensAsync(owner, snapshot, enabled, null, ct);

    /// <summary>
    /// Like the overload without <paramref name="transientFailures"/>, and collects there the included accounts whose
    /// token could not be obtained for a passing reason (server or plex.tv unreachable). Accounts that simply have no
    /// token (no plex.tv match, PIN missing, no access) are not in it: for them only the history is ever known, at
    /// scan time as well.
    /// </summary>
    public async Task<Dictionary<int, string>> ResolveUserTokensAsync(
        PlexServerConnection owner, AccountSnapshot snapshot, bool enabled, ISet<int>? transientFailures, CancellationToken ct)
    {
        var tokens = new Dictionary<int, string>();
        var others = snapshot.Accounts.Where(a => a.AccountId != snapshot.OwnerAccountId).ToList();

        if (!enabled)
        {
            foreach (var a in others)
                a.SetState(PlexAccountStateStatus.Disabled);
            return tokens;
        }

        var targets = others.Where(a => a.Included && !a.IsHidden).ToList();
        foreach (var a in others.Except(targets))
            a.SetState(PlexAccountStateStatus.NotChecked);
        if (targets.Count == 0)
            return tokens;

        string? machineId = null;
        try
        {
            machineId = (await plex.GetServerInfoAsync(owner, ct)).MachineIdentifier;
        }
        catch (PlexRequestException ex)
        {
            SetAll(targets, PlexAccountStateStatus.Error, ex.ToNotice(PlexActions.ReadServerId));
            transientFailures?.UnionWith(targets.Select(a => a.AccountId));
            return tokens;
        }
        if (string.IsNullOrEmpty(machineId))
        {
            SetAll(targets, PlexAccountStateStatus.Error, Notices.ServerIdMissing.Create());
            return tokens;
        }

        IReadOnlyDictionary<long, string> shared = new Dictionary<long, string>();
        Notice? sharedError = null;
        try
        {
            shared = await plexTv.GetSharedServerTokensAsync(owner.Token, owner.ClientIdentifier, machineId, ct);
        }
        catch (PlexTvException ex)
        {
            sharedError = ex.Notice;
        }

        foreach (var account in targets)
        {
            try
            {
                var token = await ResolveOneAsync(owner, account, machineId, shared, sharedError, ct);
                // A shared user without a token while plex.tv's share list was unreadable: unknown, not "no access".
                if (token is null && sharedError is not null && account.Kind != PlexAccountKinds.Home && account.PlexTvUserId is not null)
                    transientFailures?.Add(account.AccountId);
                if (token is not null)
                {
                    tokens[account.AccountId] = token;
                    account.SetState(PlexAccountStateStatus.Ok);
                }
            }
            catch (PlexTvException ex)
            {
                account.SetState(PlexAccountStateStatus.Error, ex.Notice);
                transientFailures?.Add(account.AccountId);
            }
            catch (ApiException ex) when (ex.Code == "secret_unreadable")
            {
                account.SetState(PlexAccountStateStatus.PinRequired, Notices.StoredPinUnreadable.Create());
            }
        }
        return tokens;
    }

    private async Task<string?> ResolveOneAsync(
        PlexServerConnection owner, PlexAccount account, string machineId,
        IReadOnlyDictionary<long, string> shared, Notice? sharedError, CancellationToken ct)
    {
        if (account.PlexTvUserId is not { } tvId)
        {
            account.SetState(PlexAccountStateStatus.Error, Notices.PlexUserNoTvAccount.Create());
            return null;
        }

        if (shared.TryGetValue(tvId, out var sharedToken))
            return sharedToken;

        if (account.Kind != PlexAccountKinds.Home)
        {
            account.SetState(PlexAccountStateStatus.Error, sharedError is not null
                ? Notices.PlexSharesUnreadable.WithCause(sharedError)
                : Notices.PlexUserNoShareToken.Create());
            return null;
        }

        var pin = secrets.Reveal(account.HomePinEncrypted, "Die gespeicherte PIN");
        if (account.PinProtected && pin.Length == 0)
        {
            account.SetState(PlexAccountStateStatus.PinRequired, Notices.HomePinRequired.Create());
            return null;
        }

        var userAuth = await plexTv.SwitchHomeUserAsync(owner.Token, owner.ClientIdentifier, tvId, pin.Length > 0 ? pin : null, ct);
        if (userAuth is null)
        {
            account.SetState(PlexAccountStateStatus.PinRequired,
                pin.Length > 0 ? Notices.HomePinRejected.Create() : Notices.HomePinDemanded.Create());
            return null;
        }

        var serverToken = await plexTv.GetServerAccessTokenAsync(userAuth, owner.ClientIdentifier, machineId, ct);
        if (serverToken is null)
        {
            account.SetState(PlexAccountStateStatus.Error, Notices.HomeNoServerAccess.Create());
        }
        return serverToken;
    }

    /// <summary>Reads each user's own watch state of the given libraries. A failing user falls back to the history.</summary>
    public async Task<Dictionary<int, IReadOnlyDictionary<string, LeafState>>> ReadUserStatesAsync(
        PlexServerConnection owner, AccountSnapshot snapshot, IReadOnlyDictionary<int, string> tokens,
        IReadOnlyList<PlexLibrarySection> libraries, List<Notice> warnings, CancellationToken ct)
    {
        var result = new Dictionary<int, IReadOnlyDictionary<string, LeafState>>();
        foreach (var (accountId, token) in tokens)
        {
            var account = snapshot.Accounts.First(a => a.AccountId == accountId);
            var userConn = owner.WithToken(token);
            var states = new Dictionary<string, LeafState>(StringComparer.Ordinal);
            try
            {
                foreach (var lib in libraries)
                {
                    var type = lib.Type == "movie" ? 1 : 4;
                    foreach (var item in await plex.GetSectionItemsAsync(userConn, lib.Key, type, ct))
                        states[item.RatingKey] = LeafState.From(item);
                }
                result[accountId] = states;
            }
            catch (PlexRequestException ex)
            {
                account.SetState(PlexAccountStateStatus.Error, ex.ToNotice(PlexActions.ReadUserState));
                logger.LogWarning("Watch state of account {AccountId} unavailable: {Kind} {Status}", accountId, ex.Kind, ex.StatusCode);
            }
        }

        foreach (var a in snapshot.Accounts.Where(a => a.StateStatus is PlexAccountStateStatus.Error or PlexAccountStateStatus.PinRequired && a.Included && !a.IsHidden))
            warnings.Add(Notices.UserStateUnreadable.WithCause(a.StateNotice ?? Notice.Legacy(string.Empty), DisplayName(a), a.AccountId));

        return result;
    }

    public static string DisplayName(PlexAccount a) => string.IsNullOrWhiteSpace(a.Name) ? $"Konto {a.AccountId}" : a.Name;

    private static void SetAll(IEnumerable<PlexAccount> accounts, string status, Notice error)
    {
        foreach (var a in accounts)
            a.SetState(status, error);
    }
}
