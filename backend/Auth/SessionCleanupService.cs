using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;

namespace PlexAutoRemover.Auth;

/// <summary>
/// Every rotation adds a refresh-token row, and rotated rows must stay until their family expires (reuse detection).
/// This removes rows whose family is past its absolute expiry, at startup and every six hours.
/// </summary>
public sealed class SessionCleanupService(IServiceScopeFactory scopeFactory, ILogger<SessionCleanupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(6));
        do
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var removed = await DeleteExpiredAsync(scope.ServiceProvider.GetRequiredService<AppDbContext>(), DateTimeOffset.UtcNow, stoppingToken);
                if (removed > 0)
                    logger.LogInformation("{Count} abgelaufene Anmeldesitzungen entfernt.", removed);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "Cleanup of expired refresh tokens failed");
            }
        }
        while (await WaitAsync(timer, stoppingToken));
    }

    public static Task<int> DeleteExpiredAsync(AppDbContext db, DateTimeOffset now, CancellationToken ct) =>
        db.RefreshTokens.Where(t => t.FamilyExpiresAt < now).ExecuteDeleteAsync(ct);

    private static async Task<bool> WaitAsync(PeriodicTimer timer, CancellationToken ct)
    {
        try
        {
            return await timer.WaitForNextTickAsync(ct);
        }
        catch (OperationCanceledException)
        {
            return false;
        }
    }
}
