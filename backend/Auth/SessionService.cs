using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Auth;

public enum RefreshOutcome
{
    Ok,

    /// <summary>No cookie, unknown token, expired, or user gone/disabled.</summary>
    Invalid,

    /// <summary>The token was rotated a moment ago (another tab won the race); retry the original request.</summary>
    Superseded,

    /// <summary>A rotated or revoked token was presented again; the whole family was revoked.</summary>
    Reused
}

/// <summary>
/// Sessions: a short-lived access cookie (ASP.NET cookie authentication, protected by Data Protection, no sliding)
/// plus a long-lived opaque refresh token that is rotated on every use. Only the refresh token's SHA-256 hash is
/// stored. A sign-in starts a token family; reuse of a rotated token revokes the family (theft detection).
/// </summary>
public sealed class SessionService(
    AppDbContext db,
    IOptions<AuthOptions> options,
    IDataProtectionProvider dataProtection,
    UserStateCache userStates,
    ActivityLogger activity,
    ILogger<SessionService> logger)
{
    public const string Scheme = CookieAuthenticationDefaults.AuthenticationScheme;
    public const string AccessCookie = "par_at";
    public const string AccessCookiePath = "/api";
    public const string RefreshCookie = "par_rt";
    public const string RefreshCookiePath = "/api/auth";
    public const string PendingCookie = "par_2fa";
    public const string PendingCookiePath = "/api/auth/login";

    private AuthOptions Options => options.Value;

    private ITimeLimitedDataProtector PendingProtector =>
        dataProtection.CreateProtector("PlexAutoRemover.Auth.Pending2fa.v1").ToTimeLimitedDataProtector();

    /// <summary>Starts a new session (new token family) or continues <paramref name="family"/> after a rotation.</summary>
    public async Task SignInAsync(HttpContext ctx, AppUser user, (string Id, DateTimeOffset ExpiresAt)? family = null, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var principal = new ClaimsPrincipal(new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString(CultureInfo.InvariantCulture)),
            new Claim(ClaimTypes.Name, user.UserName),
            new Claim(ClaimTypes.Role, user.Role),
            new Claim(AuthClaims.SecurityStamp, user.SecurityStamp)
        ], Scheme, ClaimTypes.Name, ClaimTypes.Role));

        await ctx.SignInAsync(Scheme, principal, new AuthenticationProperties
        {
            IsPersistent = true,
            IssuedUtc = now,
            ExpiresUtc = now + Options.AccessTokenLifetime,
            AllowRefresh = false
        });

        var familyId = family?.Id ?? Guid.NewGuid().ToString("N");
        var familyExpires = family?.ExpiresAt ?? now + Options.RefreshTokenAbsoluteLifetime;
        var expires = Min(now + Options.RefreshTokenSlidingLifetime, familyExpires);
        var raw = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        db.RefreshTokens.Add(new RefreshToken
        {
            UserId = user.Id,
            TokenHash = HashToken(raw),
            FamilyId = familyId,
            CreatedAt = now,
            ExpiresAt = expires,
            FamilyExpiresAt = familyExpires,
            CreatedIp = ActivityLogger.ClientIp(ctx)
        });
        await db.SaveChangesAsync(ct);
        ctx.Response.Cookies.Append(RefreshCookie, raw, CookieOptions(ctx, RefreshCookiePath, expires));
        if (ctx.Request.Cookies.ContainsKey(PendingCookie))
            ctx.Response.Cookies.Delete(PendingCookie, CookieOptions(ctx, PendingCookiePath, null));

        // After the caller saved a new stamp: drop any snapshot cached in between.
        userStates.Invalidate(user.Id);

        // The rest of this request (activity log, response body) belongs to the signed-in user.
        ctx.User = principal;
        ctx.Items[UserState.ItemKey] = new UserState(user.Id, user.UserName, user.Role, user.Disabled, user.SecurityStamp,
            user.MustChangePassword, user.MustSetup2Fa);
    }

    public async Task<(RefreshOutcome Outcome, AppUser? User)> RefreshAsync(HttpContext ctx, CancellationToken ct = default)
    {
        var raw = ctx.Request.Cookies[RefreshCookie];
        if (string.IsNullOrEmpty(raw) || raw.Length > 100)
            return (RefreshOutcome.Invalid, null);

        var now = DateTimeOffset.UtcNow;
        var hash = HashToken(raw);
        var token = await db.RefreshTokens.Include(t => t.User).FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (token is null)
        {
            ClearCookies(ctx);
            return (RefreshOutcome.Invalid, null);
        }

        // Revoked but never rotated: ended on purpose (logout, password change or reset, role change, disable, 2FA
        // reset). Other browsers of the user still hold such tokens; that is no sign of theft.
        if (token.RotatedAt is null && token.RevokedAt is not null)
        {
            ClearCookies(ctx);
            return (RefreshOutcome.Invalid, null);
        }

        // Rotated before: presenting it again is reuse (theft detection), unless two tabs raced a moment ago.
        if (token.RotatedAt is not null)
        {
            if (token.RevokedAt is null && token.RotatedAt > now - Options.RefreshReuseGrace)
                return (RefreshOutcome.Superseded, null);

            await RevokeFamilyAsync(token.FamilyId, ct);
            activity.Add(ActivityActions.RefreshTokenReuse, token.User?.UserName,
                new { familyId = token.FamilyId[..8], tokenCreatedAt = token.CreatedAt },
                new Actor(token.UserId, token.User?.UserName ?? "", ActivityLogger.ClientIp(ctx)));
            await db.SaveChangesAsync(ct);
            logger.LogWarning("Wiederverwendetes Refresh-Token für Benutzer {User} erkannt; alle Sitzungen dieser Anmeldung wurden beendet.",
                token.User?.UserName);
            ClearCookies(ctx);
            return (RefreshOutcome.Reused, null);
        }

        var user = token.User;
        if (user is null || user.Disabled || token.ExpiresAt <= now || token.FamilyExpiresAt <= now)
        {
            ClearCookies(ctx);
            return (RefreshOutcome.Invalid, null);
        }

        // Claim and successor in one transaction, and not cancellable once started:
        // - a client abort between the two would leave the token rotated without a successor (forced logout and a
        //   false theft alert at the next refresh);
        // - a session invalidation (stamp change plus revoking all tokens) is serialized with it by SQLite: either
        //   it ran first, then the claim finds the token revoked, or it runs after the commit and revokes the
        //   successor too. The user row is re-read inside, so the successor carries the current stamp.
        await using var tx = await db.Database.BeginTransactionAsync(CancellationToken.None);
        // Of two concurrent refreshes with the same token only one may rotate it.
        var claimed = await db.RefreshTokens
            .Where(t => t.Id == token.Id && t.RotatedAt == null && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RotatedAt, now), CancellationToken.None);
        if (claimed == 0)
        {
            await tx.RollbackAsync(CancellationToken.None);
            var revoked = await db.RefreshTokens.AnyAsync(t => t.Id == token.Id && t.RevokedAt != null, CancellationToken.None);
            if (!revoked)
                return (RefreshOutcome.Superseded, null);
            ClearCookies(ctx);
            return (RefreshOutcome.Invalid, null);
        }

        await db.Entry(user).ReloadAsync(CancellationToken.None);
        if (user.Disabled)
        {
            await tx.RollbackAsync(CancellationToken.None);
            ClearCookies(ctx);
            return (RefreshOutcome.Invalid, null);
        }

        await SignInAsync(ctx, user, (token.FamilyId, token.FamilyExpiresAt), CancellationToken.None);
        await tx.CommitAsync(CancellationToken.None);
        return (RefreshOutcome.Ok, user);
    }

    /// <summary>Ends the session of this browser: revokes its token family and deletes the cookies.</summary>
    public async Task<int?> SignOutAsync(HttpContext ctx, CancellationToken ct = default)
    {
        int? userId = ctx.User.UserId();
        var raw = ctx.Request.Cookies[RefreshCookie];
        if (!string.IsNullOrEmpty(raw) && raw.Length <= 100)
        {
            var hash = HashToken(raw);
            var token = await db.RefreshTokens.AsNoTracking().FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
            if (token is not null)
            {
                await RevokeFamilyAsync(token.FamilyId, ct);
                userId ??= token.UserId;
            }
        }

        await ctx.SignOutAsync(Scheme);
        ClearCookies(ctx);
        return userId;
    }

    public Task RevokeFamilyAsync(string familyId, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        return db.RefreshTokens.Where(t => t.FamilyId == familyId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
    }

    /// <summary>
    /// New security stamp plus revocation of every refresh token: all sessions of the user end at once (the access
    /// cookie fails the stamp check on its next request). The caller saves the user entity.
    /// </summary>
    public async Task InvalidateAllSessionsAsync(AppUser user, CancellationToken ct = default)
    {
        user.SecurityStamp = NewSecurityStamp();
        var now = DateTimeOffset.UtcNow;
        await db.RefreshTokens.Where(t => t.UserId == user.Id && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
        userStates.Invalidate(user.Id);
    }

    public static string NewSecurityStamp() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

    // ---- pending second factor ----

    public void IssuePendingTwoFactor(HttpContext ctx, AppUser user)
    {
        var payload = $"{user.Id.ToString(CultureInfo.InvariantCulture)}|{user.SecurityStamp}";
        var protectedValue = PendingProtector.Protect(payload, Options.PendingTwoFactorLifetime);
        ctx.Response.Cookies.Append(PendingCookie, protectedValue,
            CookieOptions(ctx, PendingCookiePath, DateTimeOffset.UtcNow + Options.PendingTwoFactorLifetime));
    }

    /// <summary>The user waiting for the second factor, or null when the cookie is missing, expired or outdated.</summary>
    public async Task<AppUser?> ReadPendingTwoFactorAsync(HttpContext ctx, CancellationToken ct = default)
    {
        var value = ctx.Request.Cookies[PendingCookie];
        if (string.IsNullOrEmpty(value) || value.Length > 2000)
            return null;

        string payload;
        try
        {
            payload = PendingProtector.Unprotect(value);
        }
        catch (CryptographicException)
        {
            return null;
        }

        var parts = payload.Split('|');
        if (parts.Length != 2 || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var userId))
            return null;
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId, ct);
        if (user is null || user.Disabled || !FixedTimeEquals(user.SecurityStamp, parts[1]))
            return null;
        return user;
    }

    // ---- helpers ----

    public static CookieOptions CookieOptions(HttpContext ctx, string path, DateTimeOffset? expires) => new()
    {
        HttpOnly = true,
        SameSite = SameSiteMode.Strict,
        Secure = ctx.Request.IsHttps,
        Path = path,
        Expires = expires,
        IsEssential = true
    };

    private static void ClearCookies(HttpContext ctx)
    {
        ctx.Response.Cookies.Delete(RefreshCookie, CookieOptions(ctx, RefreshCookiePath, null));
        ctx.Response.Cookies.Delete(AccessCookie, CookieOptions(ctx, AccessCookiePath, null));
    }

    public static string HashToken(string raw) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();

    public static bool FixedTimeEquals(string? a, string? b) =>
        a is not null && b is not null &&
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));

    private static DateTimeOffset Min(DateTimeOffset a, DateTimeOffset b) => a < b ? a : b;
}
