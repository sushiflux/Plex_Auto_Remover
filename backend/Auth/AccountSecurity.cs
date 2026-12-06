using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Auth;

/// <summary>
/// Password failures and lockout, TOTP verification with replay protection, and recovery codes. All counters and
/// one-time values are changed with single conditional UPDATE statements, so concurrent requests cannot both use the
/// same code or lose a failure count.
/// </summary>
public sealed class AccountSecurity(
    AppDbContext db,
    SecretProtector secrets,
    IOptions<AuthOptions> options,
    LoginLockout lockout,
    ActivityLogger activity,
    ILogger<AccountSecurity> logger)
{
    public const int RecoveryCodeCount = 10;
    public const string TotpIssuer = AppInfo.ProductName;

    private AuthOptions Options => options.Value;

    /// <summary>Until when <paramref name="userName"/> is locked for the caller's network (see <see cref="LoginLockout"/>), or null.</summary>
    public DateTimeOffset? LockedUntil(HttpContext http, string? userName) =>
        lockout.LockedUntil(userName, LoginLockout.Network(http), DateTimeOffset.UtcNow);

    /// <summary>
    /// Counts one failed password or second-factor check for the user name and the caller's network, for existing and
    /// unknown names alike. Returns the lockout end when this failure triggered it. Every failure is logged with its
    /// streak so admins see attacks in the activity log. Writes through its own context, so it never saves pending
    /// changes of the caller.
    /// </summary>
    public async Task<DateTimeOffset?> RecordFailureAsync(HttpContext http, string userName, AppUser? user, string kind, CancellationToken ct = default)
    {
        var failure = lockout.RecordFailure(userName, LoginLockout.Network(http), DateTimeOffset.UtcNow);
        var actor = new Actor(user?.Id, user?.UserName ?? userName, ActivityLogger.ClientIp(http));
        var target = user?.UserName ?? userName;

        await activity.WriteAsync(ActivityActions.LoginFailed, target, new { reason = kind, streak = failure.Streak }, actor, ct);
        if (failure.LockedUntil is null)
            return null;

        var minutes = (int)Options.LockoutDuration.TotalMinutes;
        await activity.WriteAsync(ActivityActions.AccountLocked, target,
            new { streak = failure.Streak, minutes, network = LoginLockout.Network(http) }, actor, ct);
        logger.LogWarning("Anmeldung für {User} von {Network} nach {Count} Fehlversuchen für {Minutes} Minuten gesperrt.",
            target, LoginLockout.Network(http), failure.Streak, minutes);
        return failure.LockedUntil;
    }

    /// <summary>An attempt while locked: refused without checking anything, but still visible in the activity log.</summary>
    public Task RecordLockedAttemptAsync(HttpContext http, string userName, AppUser? user, CancellationToken ct = default) =>
        activity.WriteAsync(ActivityActions.LoginFailed, user?.UserName ?? userName, new { reason = "locked" },
            new Actor(user?.Id, user?.UserName ?? userName, ActivityLogger.ClientIp(http)), ct);

    /// <summary>A successful sign-in ends the failure streak of this network.</summary>
    public void ResetFailures(HttpContext http, string userName) => lockout.Reset(userName, LoginLockout.Network(http));

    public static Notice LockedNotice(DateTimeOffset until, DateTimeOffset now) =>
        Notices.AccountLocked.Create(Math.Max(1, (int)Math.Ceiling((until - now).TotalMinutes)));

    public static string LockedMessage(DateTimeOffset until, DateTimeOffset now) => LockedNotice(until, now).Message;

    public static IResult LockedResult(DateTimeOffset until) =>
        ApiErrors.Result(StatusCodes.Status403Forbidden, LockedNotice(until, DateTimeOffset.UtcNow));

    // ---- TOTP ----

    public byte[] RevealTotpSecret(AppUser user) =>
        Base32.Decode(secrets.Reveal(user.TotpSecretProtected, "Das gespeicherte Zwei-Faktor-Geheimnis"));

    /// <summary>
    /// Accepts a TOTP code only for a time step newer than the last accepted one, and records that step in the same
    /// statement. A code seen before (even within its 30-second window) is refused.
    /// </summary>
    public async Task<bool> VerifyTotpAsync(AppUser user, string? code, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(user.TotpSecretProtected))
            return false;
        var step = Totp.Match(RevealTotpSecret(user), code, DateTimeOffset.UtcNow, user.LastTotpStep);
        if (step is null)
            return false;

        var accepted = await db.Users
            .Where(u => u.Id == user.Id && (u.LastTotpStep == null || u.LastTotpStep < step))
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.LastTotpStep, step), ct);
        if (accepted == 0)
            return false;
        user.LastTotpStep = step;
        return true;
    }

    // ---- recovery codes ----

    /// <summary>Replaces all recovery codes of the user. Returns the plaintext codes (shown once). The caller saves.</summary>
    public async Task<IReadOnlyList<string>> ReplaceRecoveryCodesAsync(AppUser user, CancellationToken ct = default)
    {
        await db.RecoveryCodes.Where(c => c.UserId == user.Id).ExecuteDeleteAsync(ct);
        var codes = Enumerable.Range(0, RecoveryCodeCount).Select(_ => HumanCodes.Generate(2, 5)).ToList();
        foreach (var code in codes)
            db.RecoveryCodes.Add(new RecoveryCode { UserId = user.Id, CodeHash = HumanCodes.HashNormalized(code) });
        return codes;
    }

    /// <summary>Marks a matching unused code as used; true only for the one request that wins.</summary>
    public async Task<bool> ConsumeRecoveryCodeAsync(AppUser user, string? code, CancellationToken ct = default)
    {
        var normalized = HumanCodes.Normalize(code);
        if (normalized.Length is < 8 or > 20)
            return false;
        var hash = HumanCodes.HashNormalized(normalized);
        var now = DateTimeOffset.UtcNow;
        var used = await db.RecoveryCodes
            .Where(c => c.UserId == user.Id && c.CodeHash == hash && c.UsedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.UsedAt, now), ct);
        return used == 1;
    }

    public Task<int> RemainingRecoveryCodesAsync(int userId, CancellationToken ct = default) =>
        db.RecoveryCodes.CountAsync(c => c.UserId == userId && c.UsedAt == null, ct);

    /// <summary>Removes the second factor completely (secret, replay marker, recovery codes). The caller saves.</summary>
    public async Task ClearTwoFactorAsync(AppUser user, bool enforced, CancellationToken ct = default)
    {
        user.TotpEnabled = false;
        user.TotpSecretProtected = null;
        user.LastTotpStep = null;
        user.MustSetup2Fa = enforced;
        await db.RecoveryCodes.Where(c => c.UserId == user.Id).ExecuteDeleteAsync(ct);
    }

    /// <summary>
    /// Turns the user's own 2FA off in one statement that also checks the instance-wide enforcement, so an admin
    /// switching enforcement on at the same moment cannot be overtaken (PUT /admin/security only flags users without
    /// 2FA). Returns false, changing nothing, when enforcement is on. Mirrors the values on the tracked entity and
    /// removes the recovery codes; the caller saves.
    /// </summary>
    public async Task<bool> DisableTwoFactorUnlessEnforcedAsync(AppUser user, CancellationToken ct = default)
    {
        var changed = await db.Users
            .Where(u => u.Id == user.Id && !db.Settings.Any(s => s.Enforce2Fa))
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.TotpEnabled, false)
                .SetProperty(u => u.TotpSecretProtected, (string?)null)
                .SetProperty(u => u.LastTotpStep, (long?)null)
                .SetProperty(u => u.MustSetup2Fa, false), ct);
        if (changed == 0)
            return false;
        // MustSetup2Fa stays untouched on the entity (unchanged, so not written): if enforcement was switched on
        // right after this statement, its own update has already flagged this user and must not be overwritten.
        user.TotpEnabled = false;
        user.TotpSecretProtected = null;
        user.LastTotpStep = null;
        await db.RecoveryCodes.Where(c => c.UserId == user.Id).ExecuteDeleteAsync(ct);
        return true;
    }

    /// <summary>
    /// Re-derives the user's forced-2FA obligation from the current enforcement flag in one statement. Call after
    /// writing a user whose obligation was computed from an earlier read of the flag (create, 2FA reset): whichever
    /// of the two writes comes last, the result matches the flag.
    /// </summary>
    public Task<int> SyncTwoFactorObligationAsync(int userId, CancellationToken ct = default) =>
        db.Users.Where(u => u.Id == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.MustSetup2Fa, u => !u.TotpEnabled && db.Settings.Any(x => x.Enforce2Fa)), ct);

    public string ProtectNewSecret(out string base32)
    {
        var secret = Totp.NewSecret();
        base32 = Base32.Encode(secret);
        CryptographicOperations.ZeroMemory(secret);
        return secrets.Protect(base32);
    }
}
