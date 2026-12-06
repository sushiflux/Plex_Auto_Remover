using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public static class WhitelistEndpoints
{
    public static void MapWhitelistEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/whitelist");

        group.MapGet("", async (AppDbContext db, CancellationToken ct) =>
        {
            var rows = await db.Whitelist.AsNoTracking().OrderByDescending(w => w.Id).ToListAsync(ct);
            return Results.Ok(rows.Select(ToDto));
        });

        // Removing protection can lead to a deletion, so only admins may do it; viewers may only add (keep).
        group.MapDelete("/{id:int}", async (int id, AppDbContext db, ActivityLogger activity, CancellationToken ct) =>
        {
            var entry = await db.Whitelist.FirstOrDefaultAsync(w => w.Id == id, ct);
            if (entry is null)
                return ApiErrors.NotFound(Notices.WhitelistEntryNotFound.Create(id));

            db.Whitelist.Remove(entry);
            activity.Add(ActivityActions.WhitelistRemoved, entry.Title, new { entryId = entry.Id, ratingKey = entry.PlexRatingKey });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { ok = true });
        }).RequireAuthorization(AuthPolicies.Admin);
    }

    /// <summary>
    /// <c>reasonNotice</c> is set when the reason is the default text ("Manuell geschützt", also on old rows), so the UI
    /// can show it in its language; a reason the user typed is shown as it is (<c>reasonNotice</c> is null).
    /// </summary>
    private static object ToDto(WhitelistEntry w) => new
    {
        w.Id,
        w.PlexRatingKey,
        w.PlexGuid,
        w.Title,
        w.MediaType,
        w.Reason,
        ReasonNotice = string.Equals(w.Reason, WhitelistEntry.ManualReason, StringComparison.Ordinal) ? Notices.ManualProtection.Create() : null,
        w.CreatedAt
    };
}
