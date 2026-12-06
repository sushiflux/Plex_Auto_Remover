using PlexAutoRemover.Auth;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public sealed record ScanRequest(bool SendNotification = false);

public static class ScanEndpoints
{
    public static void MapScanEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/scan").RequireAuthorization(AuthPolicies.Admin);

        group.MapPost("", async (ScanRequest? req, ScannerService scanner, ScanCoordinator coordinator, ActivityLogger activity, CancellationToken ct) =>
        {
            using var lease = coordinator.EnterOrThrow(ScanCoordinator.Scan);
            var summary = await RunLoggedAsync(scanner, activity, "manual", req?.SendNotification ?? false, ct);
            return Results.Ok(summary);
        });
    }

    /// <summary>Runs a scan and records start and end (or failure) in the activity log. Shared with the scheduler.</summary>
    public static async Task<ScanSummary> RunLoggedAsync(ScannerService scanner, ActivityLogger activity, string trigger, bool sendNotification, CancellationToken ct)
    {
        await activity.WriteAsync(ActivityActions.ScanStarted, null, new { trigger }, ct: ct);
        ScanSummary summary;
        try
        {
            summary = await scanner.RunScanAsync(sendNotification, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            await activity.WriteAsync(ActivityActions.ScanFailed, null,
                new { trigger, code = (ex as ApiException)?.Code ?? "internal_error" }, ct: CancellationToken.None);
            throw;
        }

        await activity.WriteAsync(ActivityActions.ScanFinished, null, new
        {
            trigger,
            candidateCount = summary.CandidateCount,
            totalBytes = summary.TotalBytes,
            warningCount = summary.Warnings.Count
        }, ct: ct);
        return summary;
    }
}
