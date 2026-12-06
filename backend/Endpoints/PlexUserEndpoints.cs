using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Plex;
using PlexAutoRemover.Services.Rules;

namespace PlexAutoRemover.Endpoints;

public sealed record UpdatePlexUserRequest(bool? Included, string? Pin, bool? ClearPin);

public static partial class PlexUserEndpoints
{
    [GeneratedRegex(@"^\d{4}\z", RegexOptions.CultureInvariant)]
    private static partial Regex PinRegex();

    public static void MapPlexUserEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/plex-users").RequireAuthorization(AuthPolicies.Admin);

        group.MapGet("", async (AppDbContext db, CancellationToken ct) =>
            Results.Ok(ToDtos(await db.PlexAccounts.AsNoTracking().ToListAsync(ct))));

        group.MapPut("/{accountId:int}", async (int accountId, UpdatePlexUserRequest req, AppDbContext db, SecretProtector secrets, ActivityLogger activity, CancellationToken ct) =>
        {
            var account = await db.PlexAccounts.FirstOrDefaultAsync(a => a.AccountId == accountId, ct);
            if (account is null)
                return ApiErrors.NotFound(Notices.PlexUserNotFound.Create(accountId));

            if (req.Pin is not null && req.ClearPin != true && !PinRegex().IsMatch(req.Pin))
                return ApiErrors.FieldError("pin", "invalid_pin", "Die PIN muss aus genau 4 Ziffern bestehen.");
            if (req.Pin is not null && account.Kind is PlexAccountKinds.Owner or PlexAccountKinds.Shared)
                return ApiErrors.FieldError("pin", "pin_not_applicable", "Eine PIN gibt es nur für Plex-Home-Benutzer.");

            if (req.Included is { } included)
                account.Included = included;
            if (req.ClearPin == true)
                account.HomePinEncrypted = null;
            else if (req.Pin is not null)
                account.HomePinEncrypted = secrets.Protect(req.Pin);

            if (req.ClearPin == true || req.Pin is not null)
            {
                account.SetState(PlexAccountStateStatus.NotChecked);
            }

            account.UpdatedAt = DateTimeOffset.UtcNow;
            // Only what changed, never the PIN itself.
            activity.Add(ActivityActions.PlexUserChanged, string.IsNullOrEmpty(account.Name) ? $"#{account.AccountId}" : account.Name, new
            {
                accountId = account.AccountId,
                included = req.Included,
                pinSet = req.ClearPin != true && req.Pin is not null ? true : (bool?)null,
                pinCleared = req.ClearPin == true ? true : (bool?)null
            });
            await db.SaveChangesAsync(ct);
            return Results.Ok(ToDto(account));
        });

        group.MapPost("/refresh", async (
            AppDbContext db, SettingsReader reader, PlexClient plex, PlexAccountService accounts, ScanCoordinator coordinator,
            ActivityLogger activity, CancellationToken ct) =>
        {
            using var lease = coordinator.EnterOrThrow(ScanCoordinator.AccountRefresh);
            var settings = await db.Settings.OrderBy(x => x.Id).FirstAsync(ct);
            var owner = reader.OwnerConnection(settings);
            var history = HistoryIndex.Build(await plex.GetHistoryAsync(owner, null, ct));
            var snapshot = await accounts.RefreshAsync(owner, history, [], ct);
            await accounts.ResolveUserTokensAsync(owner, snapshot, settings.PerUserStateEnabled, ct);
            activity.Add(ActivityActions.PlexUsersRefreshed, null, new { accounts = snapshot.Accounts.Count });
            await db.SaveChangesAsync(ct);
            return Results.Ok(ToDtos(snapshot.Accounts));
        });
    }

    private static IEnumerable<object> ToDtos(IEnumerable<PlexAccount> accounts) =>
        accounts
            .OrderBy(a => a.Kind == PlexAccountKinds.Owner ? 0 : a.IsHidden ? 2 : 1)
            .ThenBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(a => a.AccountId)
            .Select(ToDto);

    private static object ToDto(PlexAccount a) => new
    {
        accountId = a.AccountId,
        name = a.Name,
        kind = a.Kind,
        included = a.Included,
        hidden = a.IsHidden,
        lastActivityAt = a.LastActivityAt,
        viewCount = a.ViewCount,
        stateStatus = a.StateStatus,
        stateError = a.StateError,
        stateNotice = a.StateNotice,
        hasPin = !string.IsNullOrEmpty(a.HomePinEncrypted),
        pinProtected = a.PinProtected
    };
}
