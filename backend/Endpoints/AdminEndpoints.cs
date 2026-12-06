using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public sealed record CreateUserRequest(string? UserName, string? Role, string? InitialPassword);

public sealed record UpdateUserRequest(string? Role, bool? Disabled);

public sealed record ResetPasswordRequest(string? NewPassword);

public sealed record SecuritySettingsRequest(bool? Enforce2Fa);

/// <summary>User management, instance security and the activity log. Admin only (policy on the group).</summary>
public static class AdminEndpoints
{
    public const int MaxPageSize = 200;

    /// <summary>Value of the activity filter <c>actor</c> that selects the scheduler's own entries.</summary>
    public const string SystemActorFilter = "system";

    public static void MapAdminEndpoints(this RouteGroupBuilder secured)
    {
        var group = secured.MapGroup("/admin").RequireAuthorization(AuthPolicies.Admin).NoStore();

        group.MapGet("/users", async (AppDbContext db, LoginLockout lockout, CancellationToken ct) =>
        {
            var users = await db.Users.AsNoTracking().OrderBy(u => u.UserName).ToListAsync(ct);
            return Results.Ok(users.Select(u => AdminUserDto(u, lockout)));
        });

        group.MapPost("/users", async (CreateUserRequest req, AppDbContext db, PasswordHashing hasher, AccountSecurity security,
            LoginLockout lockout, ActivityLogger activity, CancellationToken ct) =>
        {
            var userName = CredentialRules.NormalizeUserName(req.UserName);
            if (CredentialRules.CheckUserName(userName) is { } badName)
                return ApiErrors.BadRequest(badName.Notice, "userName");
            if (!UserRoles.IsValid(req.Role))
                return InvalidRole();
            if (CredentialRules.CheckPassword(req.InitialPassword, userName) is { } badPassword)
                return ApiErrors.BadRequest(badPassword.Notice, "initialPassword");
            if (await db.Users.AnyAsync(u => u.UserName == userName, ct))
                return UserNameTaken(userName);

            var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            var user = new AppUser
            {
                UserName = userName,
                PasswordHash = hasher.Hash(req.InitialPassword!),
                Role = req.Role!,
                MustChangePassword = true,
                MustSetup2Fa = settings.Enforce2Fa,
                SecurityStamp = SessionService.NewSecurityStamp(),
                CreatedAt = DateTimeOffset.UtcNow
            };
            db.Users.Add(user);
            activity.Add(ActivityActions.UserCreated, user.UserName, new { role = user.Role });
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException)
            {
                // Unique index on the NOCASE column: a concurrent create with the same name lost the race.
                return UserNameTaken(userName);
            }
            // The flag was read before the insert; enforcement may have been switched in between.
            await security.SyncTwoFactorObligationAsync(user.Id, ct);
            var created = await db.Users.AsNoTracking().FirstAsync(u => u.Id == user.Id, ct);
            return Results.Ok(AdminUserDto(created, lockout));
        });

        group.MapPut("/users/{id:int}", async (int id, UpdateUserRequest req, HttpContext http, AppDbContext db,
            UserStateCache states, LoginLockout lockout, ActivityLogger activity, CancellationToken ct) =>
        {
            if (req.Role is not null && !UserRoles.IsValid(req.Role))
                return InvalidRole();
            var actorId = http.CurrentUser()!.Id;
            if (id == actorId && req.Role is not null && req.Role != UserRoles.Admin)
                return ApiErrors.FieldConflict("role", "cannot_demote_self", "Die eigene Administratorrolle kann nicht entfernt werden. Das muss ein anderer Administrator tun.");
            if (id == actorId && req.Disabled == true)
                return ApiErrors.FieldConflict("disabled", "cannot_disable_self", "Das eigene Konto kann nicht deaktiviert werden.");

            var before = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct);
            if (before is null)
                return UserNotFound(id);

            var roleChanges = req.Role is not null && req.Role != before.Role;
            var disabledChanges = req.Disabled is { } d && d != before.Disabled;
            if (!roleChanges && !disabledChanges)
                return Results.Ok(AdminUserDto(before, lockout));

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var stamp = SessionService.NewSecurityStamp();
            if (roleChanges && await GuardedUpdateAsync(db, id, req.Role!, null, stamp, ct) == 0)
                return LastAdmin("role");
            if (disabledChanges && await GuardedUpdateAsync(db, id, null, req.Disabled, stamp, ct) == 0)
                return LastAdmin("disabled");

            await RevokeRefreshTokensAsync(db, id, ct);
            if (roleChanges)
                activity.Add(ActivityActions.UserRoleChanged, before.UserName, new { from = before.Role, to = req.Role });
            if (disabledChanges)
                activity.Add(req.Disabled == true ? ActivityActions.UserDisabled : ActivityActions.UserEnabled, before.UserName);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            states.Invalidate(id);
            if (disabledChanges && req.Disabled == false)
                lockout.ClearAccount(before.UserName); // enabling lifts lockouts on every network

            var after = await db.Users.AsNoTracking().FirstAsync(u => u.Id == id, ct);
            return Results.Ok(AdminUserDto(after, lockout));
        });

        group.MapPost("/users/{id:int}/reset-2fa", async (int id, AppDbContext db, AccountSecurity security, SessionService sessions,
            UserStateCache states, LoginLockout lockout, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct);
            if (user is null)
                return UserNotFound(id);
            var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);

            var wasEnabled = user.TotpEnabled;
            await security.ClearTwoFactorAsync(user, settings.Enforce2Fa, ct);
            await sessions.InvalidateAllSessionsAsync(user, ct);
            activity.Add(ActivityActions.TwoFactorReset, user.UserName, new { wasEnabled });
            await db.SaveChangesAsync(ct);
            // The obligation above came from an earlier read of the flag; derive it again in one statement.
            await security.SyncTwoFactorObligationAsync(id, ct);
            states.Invalidate(id);
            var after = await db.Users.AsNoTracking().FirstAsync(u => u.Id == id, ct);
            return Results.Ok(AdminUserDto(after, lockout));
        });

        group.MapPost("/users/{id:int}/reset-password", async (int id, ResetPasswordRequest req, AppDbContext db, PasswordHashing hasher,
            SessionService sessions, UserStateCache states, LoginLockout lockout, ActivityLogger activity, CancellationToken ct) =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct);
            if (user is null)
                return UserNotFound(id);
            if (CredentialRules.CheckPassword(req.NewPassword, user.UserName) is { } bad)
                return ApiErrors.BadRequest(bad.Notice, "newPassword");

            user.PasswordHash = hasher.Hash(req.NewPassword!);
            user.MustChangePassword = true;
            await sessions.InvalidateAllSessionsAsync(user, ct);
            activity.Add(ActivityActions.PasswordReset, user.UserName);
            await db.SaveChangesAsync(ct);
            states.Invalidate(id);
            lockout.ClearAccount(user.UserName); // lifts lockouts on every network
            return Results.Ok(AdminUserDto(user, lockout));
        });

        group.MapDelete("/users/{id:int}", async (int id, HttpContext http, AppDbContext db, UserStateCache states,
            ActivityLogger activity, CancellationToken ct) =>
        {
            if (id == http.CurrentUser()!.Id)
                return ApiErrors.Conflict("cannot_delete_self", "Das eigene Konto kann nicht gelöscht werden.");
            var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct);
            if (user is null)
                return UserNotFound(id);

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.RefreshTokens.Where(t => t.UserId == id).ExecuteDeleteAsync(ct);
            await db.RecoveryCodes.Where(c => c.UserId == id).ExecuteDeleteAsync(ct);
            if (await GuardedDeleteAsync(db, id, ct) == 0)
                return LastAdmin(); // disposing the transaction rolls the token deletion back

            activity.Add(ActivityActions.UserDeleted, user.UserName, new { role = user.Role });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            states.Invalidate(id);
            return Results.Ok(new { ok = true });
        });

        group.MapGet("/security", async (AppDbContext db, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            return Results.Ok(new { enforce2Fa = s.Enforce2Fa });
        });

        group.MapPut("/security", async (SecuritySettingsRequest req, HttpContext http, AppDbContext db, UserStateCache states,
            ActivityLogger activity, CancellationToken ct) =>
        {
            if (req.Enforce2Fa is not { } enforce)
                return ApiErrors.FieldError("enforce2Fa", "invalid_request", "Feld „enforce2Fa“ (true/false) fehlt.");

            var s = await db.Settings.OrderBy(x => x.Id).FirstAsync(ct);
            if (s.Enforce2Fa == enforce)
                return Results.Ok(new { enforce2Fa = s.Enforce2Fa, affectedUsers = 0 });

            if (enforce)
            {
                // Otherwise the admin would lock themselves into the forced-setup screen with the click.
                var actorHas2Fa = await db.Users.AnyAsync(u => u.Id == http.CurrentUser()!.Id && u.TotpEnabled, ct);
                if (!actorHas2Fa)
                    return ApiErrors.Conflict("two_factor_required_for_enforce",
                        "Bitte zuerst für das eigene Konto die Zwei-Faktor-Anmeldung einrichten, dann kann sie für alle vorgeschrieben werden.");
            }

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            s.Enforce2Fa = enforce;
            var affected = enforce
                ? await db.Users.Where(u => !u.TotpEnabled).ExecuteUpdateAsync(x => x.SetProperty(u => u.MustSetup2Fa, true), ct)
                : await db.Users.Where(u => u.MustSetup2Fa).ExecuteUpdateAsync(x => x.SetProperty(u => u.MustSetup2Fa, false), ct);
            activity.Add(ActivityActions.Enforce2FaChanged, null, new { enforce2Fa = enforce, affectedUsers = affected });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            states.InvalidateAll();
            return Results.Ok(new { enforce2Fa = enforce, affectedUsers = affected });
        });

        group.MapGet("/activity", async (DateTimeOffset? from, DateTimeOffset? to, string? userName, string? action, string? actor,
            int? page, int? pageSize, AppDbContext db, CancellationToken ct) =>
        {
            var size = Math.Clamp(pageSize ?? 50, 1, MaxPageSize);
            var number = Math.Max(1, page ?? 1);
            if (userName?.Length > 64)
                return ApiErrors.FieldError("userName", "invalid_request", "Filter zu lang (höchstens 64 Zeichen).");
            if (action?.Length > 64)
                return ApiErrors.FieldError("action", "invalid_request", "Filter zu lang (höchstens 64 Zeichen).");
            if (actor is not null && actor != SystemActorFilter)
                return ApiErrors.FieldError("actor", "invalid_request", $"Unbekannter Wert für „actor“: nur „{SystemActorFilter}“ ist erlaubt.");

            var query = db.ActivityLog.AsNoTracking();
            if (actor == SystemActorFilter)
            {
                // Rows of the scheduler: no user id and the reserved name (no account and no sign-in attempt can
                // carry it, see CredentialRules.ReservedUserNames and ActivityLogger).
                query = query.Where(e => e.UserId == null && e.UserName == Actor.SystemName);
            }
            if (from is { } f)
                query = query.Where(e => e.At >= f);
            if (to is { } t)
                query = query.Where(e => e.At <= t);
            if (!string.IsNullOrWhiteSpace(userName))
            {
                var name = userName.Trim().ToLowerInvariant();
                query = query.Where(e => e.UserName.ToLower() == name);
            }
            if (!string.IsNullOrWhiteSpace(action))
                query = query.Where(e => e.Action == action.Trim());

            var total = await query.CountAsync(ct);
            var rows = await query.OrderByDescending(e => e.Id).Skip((number - 1) * size).Take(size).ToListAsync(ct);
            return Results.Ok(new
            {
                items = rows.Select(e => new
                {
                    id = e.Id,
                    at = e.At,
                    userId = e.UserId,
                    userName = e.UserName,
                    action = e.Action,
                    target = e.Target,
                    details = ParseDetails(e.DetailsJson),
                    ip = e.Ip
                }),
                total,
                page = number,
                pageSize = size
            });
        });
    }

    /// <summary>
    /// Changes role or disabled flag in one statement that also re-checks the last-admin rule against the current rows:
    /// an active admin only loses that status while another active admin exists. Returns the affected row count
    /// (0 = refused). Also rotates the security stamp so the user's sessions end immediately.
    /// </summary>
    internal static Task<int> GuardedUpdateAsync(AppDbContext db, int id, string? role, bool? disabled, string stamp, CancellationToken ct)
    {
        var query = db.Users.Where(u => u.Id == id && (u.Role != UserRoles.Admin || u.Disabled ||
                                                      db.Users.Any(o => o.Id != id && o.Role == UserRoles.Admin && !o.Disabled)));
        return role is not null
            ? query.ExecuteUpdateAsync(s => s.SetProperty(u => u.Role, role).SetProperty(u => u.SecurityStamp, stamp), ct)
            : disabled == true
                ? query.ExecuteUpdateAsync(s => s.SetProperty(u => u.Disabled, true).SetProperty(u => u.SecurityStamp, stamp), ct)
                // Enabling never removes an admin, so it skips the guard.
                : db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s
                    .SetProperty(u => u.Disabled, false)
                    .SetProperty(u => u.SecurityStamp, stamp), ct);
    }

    /// <summary>Check and delete in one statement: an active admin is only deleted while another active admin exists.</summary>
    internal static Task<int> GuardedDeleteAsync(AppDbContext db, int id, CancellationToken ct) =>
        db.Users
            .Where(u => u.Id == id && (u.Role != UserRoles.Admin || u.Disabled ||
                                       db.Users.Any(o => o.Id != id && o.Role == UserRoles.Admin && !o.Disabled)))
            .ExecuteDeleteAsync(ct);

    private static Task<int> RevokeRefreshTokensAsync(AppDbContext db, int userId, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        return db.RefreshTokens.Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);
    }

    private static JsonElement? ParseDetails(string? json)
    {
        if (string.IsNullOrEmpty(json))
            return null;
        try
        {
            using var doc = JsonDocument.Parse(json);
            return doc.RootElement.Clone();
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static object AdminUserDto(AppUser u, LoginLockout lockout) => new
    {
        id = u.Id,
        userName = u.UserName,
        role = u.Role,
        disabled = u.Disabled,
        twoFactorEnabled = u.TotpEnabled,
        mustSetup2Fa = u.MustSetup2Fa,
        mustChangePassword = u.MustChangePassword,
        lockedUntil = lockout.LockedUntilAnyNetwork(u.UserName, DateTimeOffset.UtcNow),
        createdAt = u.CreatedAt,
        lastLoginAt = u.LastLoginAt
    };

    private static IResult InvalidRole() => ApiErrors.FieldError("role", "invalid_role", "Die Rolle muss „admin“ oder „viewer“ sein.");

    private static IResult UserNameTaken(string name) => ApiErrors.Conflict(Notices.UserNameTaken.Create(name), "userName");

    private static IResult UserNotFound(int id) => ApiErrors.NotFound(Notices.UserNotFound.Create(id));

    /// <summary>The change of <paramref name="field"/> would leave no active admin; null for the delete, which has no body field.</summary>
    private static IResult LastAdmin(string? field = null) => ApiErrors.Conflict(new Notice("last_admin",
        "Das ist der letzte aktive Administrator. Erst einen anderen Benutzer zum Administrator machen, dann geht diese Änderung.", null), field);
}
