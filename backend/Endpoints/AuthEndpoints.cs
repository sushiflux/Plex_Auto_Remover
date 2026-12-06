using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public sealed record SetupRequest(string? SetupCode, string? UserName, string? Password);

public sealed record LoginRequest(string? UserName, string? Password);

public sealed record SecondFactorRequest(string? Code, string? RecoveryCode);

/// <summary>Public sign-in endpoints. Everything else under /api needs a session.</summary>
public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/auth").NoStore();

        group.MapGet("/status", async (HttpContext http, AppDbContext db, CancellationToken ct) =>
            Results.Ok(await StatusAsync(http, db, ct)));

        group.MapPost("/setup", async (SetupRequest req, HttpContext http, AppDbContext db, SetupCodeService setup,
            PasswordHashing hasher, AuthAttemptLimiter limiter, SessionService sessions, ActivityLogger activity, CancellationToken ct) =>
        {
            limiter.AcquireOrThrow(http, "setup:" + req.UserName);
            await setup.Gate.WaitAsync(ct);
            try
            {
                if (await db.Users.AnyAsync(u => u.Role == UserRoles.Admin, ct))
                    return ApiErrors.Conflict("setup_already_done", "Die Ersteinrichtung ist bereits abgeschlossen. Bitte anmelden.");
                if (!setup.Verify(req.SetupCode))
                {
                    // Who probes the setup must be visible later (address in the row); the submitted code is never logged.
                    await activity.WriteAsync(ActivityActions.SetupFailed, CredentialRules.NormalizeUserName(req.UserName),
                        new { reason = "invalid_setup_code" }, ct: ct);
                    return Json(StatusCodes.Status403Forbidden, new ApiErrorBody("invalid_setup_code",
                        $"Der Einmal-Code stimmt nicht. Er steht in der Datei {SetupCodeService.FileName} im Konfigurationsordner; nach einem Neustart gibt es einen neuen Code.",
                        Field: "setupCode"));
                }

                var userName = CredentialRules.NormalizeUserName(req.UserName);
                if (CredentialRules.CheckUserName(userName) is { } badName)
                    return ApiErrors.BadRequest(badName.Notice, "userName");
                if (CredentialRules.CheckPassword(req.Password, userName) is { } badPassword)
                    return ApiErrors.BadRequest(badPassword.Notice, "password");
                if (await db.Users.AnyAsync(u => u.UserName == userName, ct))
                    return ApiErrors.Conflict(Notices.UserNameTaken.Create(userName), "userName");

                var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
                var now = DateTimeOffset.UtcNow;
                var user = new AppUser
                {
                    UserName = userName,
                    PasswordHash = hasher.Hash(req.Password!),
                    Role = UserRoles.Admin,
                    SecurityStamp = SessionService.NewSecurityStamp(),
                    MustSetup2Fa = settings.Enforce2Fa,
                    CreatedAt = now,
                    LastLoginAt = now
                };
                db.Users.Add(user);
                await db.SaveChangesAsync(ct);
                setup.Complete();

                await sessions.SignInAsync(http, user, ct: ct);
                await activity.WriteAsync(ActivityActions.SetupCompleted, user.UserName, new { role = user.Role }, ct: ct);
                return Results.Ok(await StatusAsync(http, db, ct));
            }
            finally
            {
                setup.Gate.Release();
            }
        }).RequireRateLimiting(RateLimiting.AuthPolicy);

        group.MapPost("/login", async (LoginRequest req, HttpContext http, AppDbContext db, PasswordHashing hasher,
            AuthAttemptLimiter limiter, AccountSecurity security, SessionService sessions, ActivityLogger activity, CancellationToken ct) =>
        {
            var userName = CredentialRules.NormalizeUserName(req.UserName);
            var password = req.Password ?? string.Empty;
            limiter.AcquireOrThrow(http, userName);

            if (userName.Length is 0 or > 64 || password.Length is 0 or > CredentialRules.PasswordMaxLength)
                return InvalidCredentials();

            var user = await db.Users.FirstOrDefaultAsync(u => u.UserName == userName, ct);

            // Locked per (name, network), for unknown names exactly like for real ones: the answer never tells
            // whether the account exists, and a lockout caused elsewhere does not block this network.
            if (security.LockedUntil(http, userName) is { } lockedUntil)
            {
                await security.RecordLockedAttemptAsync(http, userName, user, ct);
                return AccountSecurity.LockedResult(lockedUntil);
            }

            if (user is null)
            {
                hasher.VerifyDummy(password);
                return await security.RecordFailureAsync(http, userName, null, "unknown_user", ct) is { } until
                    ? AccountSecurity.LockedResult(until)
                    : InvalidCredentials();
            }

            if (!hasher.Verify(password, user.PasswordHash))
            {
                return await security.RecordFailureAsync(http, userName, user, "password", ct) is { } until
                    ? AccountSecurity.LockedResult(until)
                    : InvalidCredentials();
            }

            if (user.Disabled)
            {
                await activity.WriteAsync(ActivityActions.LoginFailed, user.UserName, new { reason = "disabled" },
                    new Actor(user.Id, user.UserName, ActivityLogger.ClientIp(http)), ct);
                return ApiErrors.Result(StatusCodes.Status403Forbidden, "account_disabled",
                    "Dieses Konto ist deaktiviert. Bitte einen Administrator, es wieder freizugeben.");
            }

            if (hasher.NeedsRehash(user.PasswordHash))
                user.PasswordHash = hasher.Hash(password);

            if (user.TotpEnabled)
            {
                await db.SaveChangesAsync(ct);
                sessions.IssuePendingTwoFactor(http, user);
                return Results.Ok(new { twoFactorRequired = true });
            }

            return await CompleteLoginAsync(http, user, "password", db, security, sessions, activity, ct);
        }).RequireRateLimiting(RateLimiting.AuthPolicy);

        group.MapPost("/login/2fa", async (SecondFactorRequest req, HttpContext http, AppDbContext db, AuthAttemptLimiter limiter,
            AccountSecurity security, SessionService sessions, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await sessions.ReadPendingTwoFactorAsync(http, ct);
            if (user is null)
                return ApiErrors.Result(StatusCodes.Status401Unauthorized, "two_factor_session_expired",
                    "Die Anmeldung ist abgelaufen (5 Minuten). Bitte erneut mit Benutzername und Passwort anmelden.");

            limiter.AcquireOrThrow(http, user.UserName);
            if (security.LockedUntil(http, user.UserName) is { } lockedUntil)
            {
                await security.RecordLockedAttemptAsync(http, user.UserName, user, ct);
                return AccountSecurity.LockedResult(lockedUntil);
            }

            var usesRecovery = !string.IsNullOrWhiteSpace(req.RecoveryCode);
            var ok = usesRecovery
                ? await security.ConsumeRecoveryCodeAsync(user, req.RecoveryCode, ct)
                : await security.VerifyTotpAsync(user, req.Code, ct);
            if (!ok)
            {
                return await security.RecordFailureAsync(http, user.UserName, user, usesRecovery ? "recovery_code" : "totp", ct) is { } until
                    ? AccountSecurity.LockedResult(until)
                    : Json(StatusCodes.Status401Unauthorized, usesRecovery
                        ? new ApiErrorBody("invalid_recovery_code", "Der Wiederherstellungscode ist ungültig oder wurde schon verwendet.", Field: "recoveryCode")
                        : new ApiErrorBody("invalid_two_factor_code",
                            "Der Code aus der Authenticator-App stimmt nicht oder wurde schon verwendet. Bitte den nächsten Code eingeben.", Field: "code"));
            }

            if (usesRecovery)
            {
                var remaining = await security.RemainingRecoveryCodesAsync(user.Id, ct);
                activity.Add(ActivityActions.RecoveryCodeUsed, user.UserName, new { remaining },
                    new Actor(user.Id, user.UserName, ActivityLogger.ClientIp(http)));
            }

            return await CompleteLoginAsync(http, user, usesRecovery ? "recovery_code" : "totp", db, security, sessions, activity, ct);
        }).RequireRateLimiting(RateLimiting.AuthPolicy);

        group.MapPost("/refresh", async (HttpContext http, AppDbContext db, SessionService sessions, CancellationToken ct) =>
        {
            var (outcome, _) = await sessions.RefreshAsync(http, ct);
            return outcome switch
            {
                RefreshOutcome.Ok => Results.Ok(await StatusAsync(http, db, ct)),
                RefreshOutcome.Superseded => ApiErrors.Conflict("refresh_superseded",
                    "Die Sitzung wurde gerade in einem anderen Tab erneuert. Bitte die Anfrage wiederholen."),
                _ => ApiErrors.Result(StatusCodes.Status401Unauthorized, "not_authenticated",
                    "Die Sitzung ist abgelaufen oder wurde beendet. Bitte erneut anmelden.")
            };
        });

        group.MapPost("/logout", async (HttpContext http, AppDbContext db, SessionService sessions, ActivityLogger activity, CancellationToken ct) =>
        {
            var name = http.CurrentUser()?.UserName;
            var userId = await sessions.SignOutAsync(http, ct);
            if (userId is not null)
            {
                name ??= await db.Users.Where(u => u.Id == userId).Select(u => u.UserName).FirstOrDefaultAsync(ct);
                await activity.WriteAsync(ActivityActions.Logout, name, null, new Actor(userId, name ?? "", ActivityLogger.ClientIp(http)), ct);
            }
            return Results.Ok(new { ok = true });
        });
    }

    private static IResult Json(int statusCode, ApiErrorBody body) => Results.Json(body, statusCode: statusCode);

    private static IResult InvalidCredentials() =>
        ApiErrors.Result(StatusCodes.Status401Unauthorized, "invalid_credentials", "Benutzername oder Passwort ist falsch.");

    private static async Task<IResult> CompleteLoginAsync(HttpContext http, AppUser user, string method, AppDbContext db,
        AccountSecurity security, SessionService sessions, ActivityLogger activity, CancellationToken ct)
    {
        security.ResetFailures(http, user.UserName);
        user.LastLoginAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        await sessions.SignInAsync(http, user, ct: ct);
        await activity.WriteAsync(ActivityActions.LoginSucceeded, user.UserName, new { method }, ct: ct);
        return Results.Ok(await StatusAsync(http, db, ct));
    }

    /// <summary>Body of <c>GET /api/auth/status</c>; login, setup and refresh return the same shape.</summary>
    public static async Task<object> StatusAsync(HttpContext http, AppDbContext db, CancellationToken ct)
    {
        var setupRequired = !await db.Users.AnyAsync(u => u.Role == UserRoles.Admin, ct);
        var current = http.CurrentUser();
        var user = current is null ? null : await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == current.Id, ct);
        return new
        {
            setupRequired,
            authenticated = user is not null,
            twoFactorRequired = false,
            user = user is null ? null : UserDto(user),
            passwordRules = CredentialRules.PasswordRulesDto,
            userNameRules = CredentialRules.UserNameRulesDto
        };
    }

    public static object UserDto(AppUser u) => new
    {
        id = u.Id,
        userName = u.UserName,
        role = u.Role,
        twoFactorEnabled = u.TotpEnabled,
        mustSetup2Fa = u.MustSetup2Fa,
        mustChangePassword = u.MustChangePassword,
        preferredLanguage = u.PreferredLanguage,
        preferredTheme = u.PreferredTheme
    };
}
