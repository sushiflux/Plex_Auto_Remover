using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public static class LogEndpoints
{
    public static void MapLogEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/logs");

        group.MapGet("", async (AppDbContext db, CancellationToken ct) =>
        {
            var rows = await db.DeletionLogs.AsNoTracking().OrderByDescending(l => l.Id).Take(500).ToListAsync(ct);
            return Results.Ok(rows.Select(ToDto));
        });
    }

    /// <summary>
    /// <c>reason</c> and <c>errorMessage</c> stay as they were; <c>notice</c> adds params and cause for rows written
    /// with the structured form and is null for older rows (they keep showing their message).
    /// </summary>
    private static object ToDto(DeletionLog l) => new
    {
        l.Id,
        l.PlexRatingKey,
        l.Title,
        l.MediaType,
        l.FilePath,
        l.FileSizeBytes,
        l.WasDryRun,
        l.Succeeded,
        l.ErrorMessage,
        l.ExecutedAt,
        l.Outcome,
        l.Method,
        l.Reason,
        Notice = Notice.FromJson(l.NoticeJson),
        l.TriggeredByUserId,
        l.TriggeredBy
    };
}
