using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public static class UpdateEndpoints
{
    public static void MapUpdateEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/updates");

        group.MapGet("", async (bool? force, HttpContext http, AppDbContext db, UpdateCheckService updater, AppInfo app, IHostEnvironment env, CancellationToken ct) =>
        {
            // Everyone sees the cached result; a forced check (a request to GitHub right now) is an admin action.
            if (force == true && !http.IsAdmin())
                return ApiErrors.Result(StatusCodes.Status403Forbidden, "forbidden", "Nur Administratoren dürfen sofort nach Updates suchen.");
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            var isManual = force == true;
            if (env.IsDevelopment() && !isManual)
            {
                return Results.Ok(new UpdateCheckResult
                {
                    UpdateAvailable = false,
                    CurrentVersion = app.Version,
                    SelectedChannel = s.UpdateChannel,
                    DockerTag = s.UpdateChannel is "beta" or "nightly" ? s.UpdateChannel : "latest",
                    CheckedAt = DateTimeOffset.UtcNow
                });
            }

            return Results.Ok(await updater.CheckAsync(app.Version, s.UpdateChannel, isManual, ct));
        });
    }
}
