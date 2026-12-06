using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public static class DashboardEndpoints
{
    public static void MapDashboardEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/dashboard");

        group.MapGet("", async (AppDbContext db, SettingsReader reader, ScanCoordinator coordinator, CancellationToken ct) =>
        {
            var s = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync(ct);
            var pending = db.Candidates.Where(c => c.Status == CandidateStatus.Pending);
            var deleted = db.DeletionLogs.Where(l => l.Outcome == DeletionOutcomes.Deleted);

            return Results.Ok(new
            {
                plexConfigured = reader.IsPlexConfigured(s),
                dryRun = s.DryRun,
                inactivityDays = s.InactivityDays,
                scanIntervalDays = s.ScanIntervalDays,
                lastScanAt = s.LastScanAt,
                nextScanAt = s.NextScanAt,
                pendingCount = await pending.CountAsync(ct),
                pendingBytes = await pending.SumAsync(c => c.FileSizeBytes, ct),
                deletedCount = await deleted.CountAsync(ct),
                freedBytes = await deleted.SumAsync(l => l.FileSizeBytes, ct),
                whitelistCount = await db.Whitelist.CountAsync(ct),
                deletionMethod = s.DeletionMethod,
                busyOperation = coordinator.CurrentOperation
            });
        });
    }
}
