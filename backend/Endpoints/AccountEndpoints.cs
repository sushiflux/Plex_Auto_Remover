using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

/// <summary>Missing or null = unchanged; empty string = reset to "follow browser/system".</summary>
public sealed record PreferencesRequest(string? Language, string? Theme);

public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

public sealed record ConfirmTwoFactorRequest(string? Code);

public sealed record DisableTwoFactorRequest(string? Password, string? Code);

public sealed record PasswordConfirmRequest(string? Password);

/// <summary>The signed-in user's own account. Mapped below the authenticated group (viewer and admin).</summary>
public static class AccountEndpoints
{
    public static void MapAccountEndpoints(this RouteGroupBuilder secured)
    {
        var group = secured.MapGroup("/account").NoStore();

        group.MapGet("", async (HttpContext http, AppDbContext db, AccountSecurity security, CancellationToken ct) =>
        {
            var user = await CurrentAsync(http, db, ct);
            // Instance-wide enforcement, so every user (viewers too) sees why "disable 2FA" is not offered.
            var enforce2Fa = await db.Settings.AsNoTracking().OrderBy(x => x.Id).Select(s => s.Enforce2Fa).FirstAsync(ct);
            return Results.Ok(new
            {
                id = user.Id,
                enforce2Fa,
                userName = user.UserName,
                role = user.Role,
                twoFactorEnabled = user.TotpEnabled,
                recoveryCodesRemaining = user.TotpEnabled ? await security.RemainingRecoveryCodesAsync(user.Id, ct) : 0,
                mustSetup2Fa = user.MustSetup2Fa,
                mustChangePassword = user.MustChangePassword,
                preferredLanguage = user.PreferredLanguage,
                preferredTheme = user.PreferredTheme,
                createdAt = user.CreatedAt,
                lastLoginAt = user.LastLoginAt
            });
        });

        group.MapPut("/preferences", async (PreferencesRequest req, HttpContext http, AppDbContext db, CancellationToken ct) =>
        {
            if (req.Language is not (null or "" or "de" or "en"))
                return ApiErrors.FieldError("language", "invalid_language", "Die Sprache muss „de“, „en“ oder leer (Browser-Einstellung) sein.");
            if (req.Theme is not (null or "" or "light" or "dark"))
                return ApiErrors.FieldError("theme", "invalid_theme", "Das Farbschema muss „light“, „dark“ oder leer (System-Einstellung) sein.");

            var user = await CurrentAsync(http, db, ct);
            if (req.Language is not null)
                user.PreferredLanguage = req.Language.Length == 0 ? null : req.Language;
            if (req.Theme is not null)
                user.PreferredTheme = req.Theme.Length == 0 ? null : req.Theme;
            await db.SaveChangesAsync(ct);
            return Results.Ok(AuthEndpoints.UserDto(user));
        });

        group.MapPost("/password", async (ChangePasswordRequest req, HttpContext http, AppDbContext db, PasswordHashing hasher,
            AuthAttemptLimiter limiter, AccountSecurity security, SessionService sessions, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await CurrentAsync(http, db, ct);
            limiter.AcquireOrThrow(http, user.UserName);
            if (await CheckPasswordAsync(http, user, req.CurrentPassword, "currentPassword", hasher, security, ct) is { } refused)
                return refused;
            if (CredentialRules.CheckPassword(req.NewPassword, user.UserName) is { } bad)
                return ApiErrors.BadRequest(bad.Notice, "newPassword");
            if (string.Equals(req.CurrentPassword, req.NewPassword, StringComparison.Ordinal))
                return ApiErrors.FieldError("newPassword", "password_unchanged", "Das neue Passwort muss sich vom bisherigen unterscheiden.");

            user.PasswordHash = hasher.Hash(req.NewPassword!);
            user.MustChangePassword = false;
            await sessions.InvalidateAllSessionsAsync(user, ct);
            activity.Add(ActivityActions.PasswordChanged, user.UserName);
            await db.SaveChangesAsync(ct);

            // Every other session ended with the new stamp; this browser continues with a fresh one.
            await sessions.SignInAsync(http, user, ct: ct);
            return Results.Ok(await AuthEndpoints.StatusAsync(http, db, ct));
        }).AllowDuringRestriction(RestrictionFlags.PasswordChange);

        group.MapPost("/2fa/setup", async (HttpContext http, AppDbContext db, AccountSecurity security, CancellationToken ct) =>
        {
            var user = await CurrentAsync(http, db, ct);
            if (user.TotpEnabled)
                return ApiErrors.Conflict("two_factor_already_enabled",
                    "Die Zwei-Faktor-Anmeldung ist bereits eingerichtet. Zum Wechseln des Geräts zuerst deaktivieren oder von einem Administrator zurücksetzen lassen.");

            user.TotpSecretProtected = security.ProtectNewSecret(out var secret);
            user.LastTotpStep = null;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new
            {
                secret,
                otpauthUri = Totp.OtpAuthUri(AccountSecurity.TotpIssuer, user.UserName, Base32.Decode(secret)),
                issuer = AccountSecurity.TotpIssuer,
                digits = Totp.Digits,
                period = Totp.StepSeconds,
                algorithm = "SHA1"
            });
        }).AllowDuringRestriction(RestrictionFlags.TwoFactorSetup);

        group.MapPost("/2fa/confirm", async (ConfirmTwoFactorRequest req, HttpContext http, AppDbContext db, AccountSecurity security,
            AuthAttemptLimiter limiter, UserStateCache states, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await CurrentAsync(http, db, ct);
            if (user.TotpEnabled)
                return ApiErrors.Conflict("two_factor_already_enabled", "Die Zwei-Faktor-Anmeldung ist bereits eingerichtet.");
            if (string.IsNullOrEmpty(user.TotpSecretProtected))
                return ApiErrors.BadRequest("two_factor_setup_missing", "Bitte zuerst die Einrichtung starten (QR-Code anzeigen lassen).");

            limiter.AcquireOrThrow(http, user.UserName);
            if (!await security.VerifyTotpAsync(user, req.Code, ct))
                return InvalidCode();

            user.TotpEnabled = true;
            user.MustSetup2Fa = false;
            var codes = await security.ReplaceRecoveryCodesAsync(user, ct);
            activity.Add(ActivityActions.TwoFactorEnabled, user.UserName);
            await db.SaveChangesAsync(ct);
            states.Invalidate(user.Id);
            return Results.Ok(new { recoveryCodes = codes });
        }).AllowDuringRestriction(RestrictionFlags.TwoFactorSetup);

        group.MapPost("/2fa/disable", async (DisableTwoFactorRequest req, HttpContext http, AppDbContext db, AccountSecurity security,
            PasswordHashing hasher, AuthAttemptLimiter limiter, SessionService sessions, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await CurrentAsync(http, db, ct);
            var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            if (settings.Enforce2Fa)
                return Enforced();
            if (!user.TotpEnabled)
                return ApiErrors.Conflict("two_factor_not_enabled", "Die Zwei-Faktor-Anmeldung ist nicht eingerichtet.");

            limiter.AcquireOrThrow(http, user.UserName);
            if (await CheckPasswordAsync(http, user, req.Password, "password", hasher, security, ct) is { } refused)
                return refused;
            if (!await security.VerifyTotpAsync(user, req.Code, ct))
            {
                return await security.RecordFailureAsync(http, user.UserName, user, "reauth_totp", ct) is { } until
                    ? AccountSecurity.LockedResult(until)
                    : InvalidCode();
            }

            // The flag read above may be stale after the password and TOTP checks: enforcement is checked again in
            // the very statement that turns 2FA off.
            if (!await security.DisableTwoFactorUnlessEnforcedAsync(user, ct))
                return Enforced();
            await sessions.InvalidateAllSessionsAsync(user, ct);
            activity.Add(ActivityActions.TwoFactorDisabled, user.UserName);
            await db.SaveChangesAsync(ct);
            await sessions.SignInAsync(http, user, ct: ct);
            return Results.Ok(await AuthEndpoints.StatusAsync(http, db, ct));
        });

        group.MapPost("/2fa/recovery-codes", async (PasswordConfirmRequest req, HttpContext http, AppDbContext db, AccountSecurity security,
            PasswordHashing hasher, AuthAttemptLimiter limiter, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await CurrentAsync(http, db, ct);
            if (!user.TotpEnabled)
                return ApiErrors.Conflict("two_factor_not_enabled", "Die Zwei-Faktor-Anmeldung ist nicht eingerichtet.");

            limiter.AcquireOrThrow(http, user.UserName);
            if (await CheckPasswordAsync(http, user, req.Password, "password", hasher, security, ct) is { } refused)
                return refused;

            var codes = await security.ReplaceRecoveryCodesAsync(user, ct);
            activity.Add(ActivityActions.RecoveryCodesRegenerated, user.UserName);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { recoveryCodes = codes });
        });
    }

    /// <summary>The tracked entity of the signed-in user. The authorization policy guarantees there is one.</summary>
    private static async Task<AppUser> CurrentAsync(HttpContext http, AppDbContext db, CancellationToken ct)
    {
        var id = http.CurrentUser()?.Id ?? throw new ApiException(StatusCodes.Status401Unauthorized, "not_authenticated", "Nicht angemeldet.");
        return await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct)
               ?? throw new ApiException(StatusCodes.Status401Unauthorized, "not_authenticated", "Das Konto existiert nicht mehr.");
    }

    /// <summary>
    /// Re-authentication with the current password. Wrong guesses count toward the same lockout as the sign-in (per
    /// account and network) and appear as login_failed (reason reauth_password), so a hijacked session cannot guess
    /// the password unseen. Returns null when the password is right, otherwise the response to send.
    /// </summary>
    private static async Task<IResult?> CheckPasswordAsync(HttpContext http, AppUser user, string? password, string field, PasswordHashing hasher,
        AccountSecurity security, CancellationToken ct)
    {
        if (security.LockedUntil(http, user.UserName) is { } lockedUntil)
        {
            await security.RecordLockedAttemptAsync(http, user.UserName, user, ct);
            return AccountSecurity.LockedResult(lockedUntil);
        }
        if (string.IsNullOrEmpty(password))
            return WrongPassword(field); // nothing was guessed
        if (password.Length <= CredentialRules.PasswordMaxLength && hasher.Verify(password, user.PasswordHash))
            return null;
        return await security.RecordFailureAsync(http, user.UserName, user, "reauth_password", ct) is { } until
            ? AccountSecurity.LockedResult(until)
            : WrongPassword(field);
    }

    private static IResult Enforced() => ApiErrors.Conflict("two_factor_enforced",
        "Die Zwei-Faktor-Anmeldung ist für alle Konten vorgeschrieben und kann nicht deaktiviert werden.");

    private static IResult WrongPassword(string field) =>
        ApiErrors.FieldError(field, "invalid_current_password", "Das eingegebene Passwort ist falsch.");

    private static IResult InvalidCode() =>
        ApiErrors.FieldError("code", "invalid_two_factor_code",
            "Der Code aus der Authenticator-App stimmt nicht oder wurde schon verwendet. Bitte den nächsten Code eingeben (Uhrzeit des Geräts prüfen).");
}
