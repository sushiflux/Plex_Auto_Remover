using Microsoft.Extensions.Options;
using PlexAutoRemover.Security;

namespace PlexAutoRemover.Auth;

/// <summary>Result of one counted failure: the streak so far and, when this failure locked, until when.</summary>
public sealed record LockoutFailure(int Streak, DateTimeOffset? LockedUntil);

/// <summary>
/// Failed password and second-factor checks, counted per (user name, client network): an IPv4 address or an IPv6 /64,
/// see <see cref="RateLimiting.ClientPartitionKey"/>. Someone failing from one network therefore locks only that
/// network out of the account; the real user signing in from another network is not affected. Unknown user names are
/// counted the same way, so the answers never reveal which names exist.
///
/// Kept in memory on purpose: a restart of the app (container) lifts every lockout, which is the operator's recovery
/// path when no other admin can help. Behind a reverse proxy without TRUSTED_PROXIES every request carries the proxy's
/// address, so all clients behind that proxy share one network here.
/// </summary>
public sealed class LoginLockout(IOptions<AuthOptions> options)
{
    /// <summary>Upper bound of tracked (name, network) pairs; protects memory against name spraying.</summary>
    public const int MaxEntries = 10_000;

    private sealed class Entry
    {
        public int Failures;
        public DateTimeOffset LastFailure;
        public DateTimeOffset? LockedUntil;
    }

    private readonly Dictionary<(string Account, string Network), Entry> _entries = [];
    private readonly Lock _gate = new();

    private AuthOptions Options => options.Value;

    /// <summary>Case-insensitive key of a submitted or stored user name.</summary>
    public static string AccountKey(string? userName)
    {
        var key = CredentialRules.NormalizeUserName(userName).ToLowerInvariant();
        return key.Length > 64 ? key[..64] : key;
    }

    public static string Network(HttpContext ctx) => RateLimiting.ClientPartitionKey(ctx.Connection.RemoteIpAddress);

    public int Count
    {
        get { lock (_gate) return _entries.Count; }
    }

    /// <summary>Until when this account is locked for this network, or null.</summary>
    public DateTimeOffset? LockedUntil(string? userName, string network, DateTimeOffset now)
    {
        lock (_gate)
        {
            return _entries.TryGetValue((AccountKey(userName), network), out var e) && e.LockedUntil is { } until && until > now ? until : null;
        }
    }

    /// <summary>The latest lockout of this account over all networks (admin user list).</summary>
    public DateTimeOffset? LockedUntilAnyNetwork(string? userName, DateTimeOffset now)
    {
        var account = AccountKey(userName);
        lock (_gate)
        {
            DateTimeOffset? latest = null;
            foreach (var ((a, _), e) in _entries)
            {
                if (a == account && e.LockedUntil is { } until && until > now && (latest is null || until > latest))
                    latest = until;
            }
            return latest;
        }
    }

    /// <summary>
    /// Counts one failure. A streak ends when no failure happened for one lockout duration; at
    /// <see cref="AuthOptions.MaxFailedLogins"/> the pair is locked for <see cref="AuthOptions.LockoutDuration"/>.
    /// </summary>
    public LockoutFailure RecordFailure(string? userName, string network, DateTimeOffset now)
    {
        var key = (AccountKey(userName), network);
        lock (_gate)
        {
            if (!_entries.TryGetValue(key, out var e))
            {
                if (_entries.Count >= MaxEntries)
                    Prune(now);
                _entries[key] = e = new Entry();
            }

            if (e.LockedUntil is { } until && until <= now)
                e.LockedUntil = null;
            if (now - e.LastFailure > Options.LockoutDuration)
                e.Failures = 0;

            e.Failures++;
            e.LastFailure = now;
            var streak = e.Failures;
            if (streak < Options.MaxFailedLogins)
                return new LockoutFailure(streak, null);

            e.Failures = 0;
            e.LockedUntil = now + Options.LockoutDuration;
            return new LockoutFailure(streak, e.LockedUntil);
        }
    }

    /// <summary>A successful sign-in from this network ends its streak.</summary>
    public void Reset(string? userName, string network)
    {
        lock (_gate)
            _entries.Remove((AccountKey(userName), network));
    }

    /// <summary>Lifts the lockouts of an account on every network (admin password reset or re-enable).</summary>
    public void ClearAccount(string? userName)
    {
        var account = AccountKey(userName);
        lock (_gate)
        {
            foreach (var key in _entries.Keys.Where(k => k.Account == account).ToList())
                _entries.Remove(key);
        }
    }

    /// <summary>Drops finished streaks first; if the table is still full, the oldest unlocked ones, then the oldest.</summary>
    private void Prune(DateTimeOffset now)
    {
        foreach (var key in _entries.Where(kv => kv.Value.LockedUntil is not { } u || u <= now)
                     .Where(kv => now - kv.Value.LastFailure > Options.LockoutDuration)
                     .Select(kv => kv.Key).ToList())
            _entries.Remove(key);

        if (_entries.Count < MaxEntries)
            return;
        var victims = _entries
            .OrderBy(kv => kv.Value.LockedUntil is { } u && u > now ? 1 : 0)
            .ThenBy(kv => kv.Value.LastFailure)
            .Take(_entries.Count - MaxEntries + 1 + MaxEntries / 10)
            .Select(kv => kv.Key)
            .ToList();
        foreach (var key in victims)
            _entries.Remove(key);
    }
}
