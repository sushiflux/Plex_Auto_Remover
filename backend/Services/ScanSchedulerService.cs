using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Endpoints;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services.Deletion;

namespace PlexAutoRemover.Services;

public sealed class ScanSchedulerService(
    IServiceScopeFactory scopeFactory,
    ScanCoordinator coordinator,
    ILogger<ScanSchedulerService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Check once per hour whether a scheduled scan is due
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await CheckAndRunIfDueAsync(stoppingToken);
            }
            catch (ApiException ex)
            {
                logger.LogWarning("Geplanter Scan fehlgeschlagen: {Code} – {Message}", ex.Code, ex.Message);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "Scheduled scan check failed");
            }

            try
            {
                await timer.WaitForNextTickAsync(stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }

    private async Task CheckAndRunIfDueAsync(CancellationToken ct)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstOrDefaultAsync(ct);
        if (settings is null || string.IsNullOrWhiteSpace(settings.PlexUrl) || string.IsNullOrWhiteSpace(settings.PlexTokenProtected))
            return;

        if (!settings.NextScanAt.HasValue || settings.NextScanAt.Value > DateTimeOffset.UtcNow)
            return;

        using var lease = coordinator.TryEnter(ScanCoordinator.Scan);
        if (lease is null)
        {
            logger.LogInformation("Geplanter Scan übersprungen: {Operation} läuft bereits.", coordinator.CurrentOperation);
            return;
        }

        var scanner = scope.ServiceProvider.GetRequiredService<ScannerService>();
        var activity = scope.ServiceProvider.GetRequiredService<ActivityLogger>();
        logger.LogInformation("Geplanter Plex-Scan startet");
        // No HTTP request in this scope, so the activity log and the deletion log record "System".
        var summary = await ScanEndpoints.RunLoggedAsync(scanner, activity, "scheduled", sendNotification: true, ct);

        if (!settings.AutoDeleteOnScan || summary.CandidateCount == 0)
            return;

        var pendingIds = await db.Candidates
            .Where(c => c.Status == CandidateStatus.Pending)
            .Select(c => c.Id)
            .ToListAsync(ct);
        if (pendingIds.Count == 0)
            return;

        logger.LogInformation("Automatisches Löschen aktiv: {Count} Kandidaten werden erneut geprüft und gelöscht", pendingIds.Count);
        var deletion = scope.ServiceProvider.GetRequiredService<DeletionService>();
        var result = await deletion.ExecuteAsync(pendingIds, dryRunOverride: null, ct);
        logger.LogInformation("Automatisches Löschen: {Ok} gelöscht, {Failed} fehlgeschlagen, {Skipped} übersprungen",
            result.SucceededCount, result.FailedCount, result.SkippedCount);
    }
}
