using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Auth;

/// <summary>What every authenticated request needs to know about its user, read from the database.</summary>
public sealed record UserState(
    int Id,
    string UserName,
    string Role,
    bool Disabled,
    string SecurityStamp,
    bool MustChangePassword,
    bool MustSetup2Fa)
{
    public const string ItemKey = "par.userState";

    public bool IsAdmin => Role == UserRoles.Admin;
}

/// <summary>
/// Short-lived per-user snapshot so the security stamp can be checked on every request without a query each time.
/// Every change made by this process invalidates the entry at once; the lifetime (≤ 30 s) only bounds staleness for
/// changes made outside the app.
/// </summary>
public sealed class UserStateCache(IMemoryCache cache, IOptions<AuthOptions> options)
{
    private long _generation;

    private string Key(int userId) => "par.user." + Interlocked.Read(ref _generation) + "." + userId;

    public async Task<UserState?> GetAsync(int userId, AppDbContext db, CancellationToken ct = default)
    {
        if (cache.TryGetValue(Key(userId), out UserState? cached))
            return cached;

        var state = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new UserState(u.Id, u.UserName, u.Role, u.Disabled, u.SecurityStamp, u.MustChangePassword, u.MustSetup2Fa))
            .FirstOrDefaultAsync(ct);
        cache.Set(Key(userId), state, options.Value.UserStateCacheLifetime);
        return state;
    }

    public void Invalidate(int userId) => cache.Remove(Key(userId));

    /// <summary>Drops every snapshot (instance-wide changes such as enforcing 2FA).</summary>
    public void InvalidateAll() => Interlocked.Increment(ref _generation);
}

public static class AuthClaims
{
    public const string SecurityStamp = "par:stamp";

    public static int? UserId(this ClaimsPrincipal principal) =>
        int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    /// <summary>The validated snapshot of the current user, or null when the request is anonymous.</summary>
    public static UserState? CurrentUser(this HttpContext ctx) =>
        ctx.Items.TryGetValue(UserState.ItemKey, out var value) ? value as UserState : null;

    public static bool IsAdmin(this HttpContext ctx) => ctx.CurrentUser()?.IsAdmin == true;
}
