using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Models;
using Xunit;

namespace PlexAutoRemover.Tests;

/// <summary>Switching several Plex users off at once (two PUTs a few milliseconds apart) must keep every change.</summary>
public sealed class PlexUserConcurrencyTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TwoUsersSwitchedOffConcurrently_BothStayOff()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            db.PlexAccounts.AddRange(
                new PlexAccount { AccountId = 1, Name = "owner", Kind = PlexAccountKinds.Owner, ViewCount = 3 },
                new PlexAccount { AccountId = 7, Name = "anna", Kind = PlexAccountKinds.Shared, ViewCount = 1 });
            await db.SaveChangesAsync(Ct);
            return 0;
        });

        for (var round = 0; round < 10; round++)
        {
            var value = round % 2 == 1;
            using var start = new SemaphoreSlim(0);
            var owner = Task.Run(async () => { await start.WaitAsync(Ct); return await admin.PutAsync("/api/plex-users/1", new { included = value }); }, Ct);
            var anna = Task.Run(async () => { await start.WaitAsync(Ct); return await admin.PutAsync("/api/plex-users/7", new { included = value }); }, Ct);
            start.Release(2);
            var responses = await Task.WhenAll(owner, anna);

            foreach (var res in responses)
            {
                var body = await res.Content.ReadAsStringAsync(Ct);
                Assert.True(res.StatusCode == HttpStatusCode.OK, $"round {round}: {(int)res.StatusCode} {body}");
                Assert.Equal(value, JsonDocument.Parse(body).RootElement.GetProperty("included").GetBoolean());
            }

            var stored = await app.WithDbAsync(db => db.PlexAccounts.AsNoTracking().OrderBy(a => a.AccountId).Select(a => a.Included).ToListAsync(Ct));
            Assert.Equal([value, value], stored);

            var listed = await TestSession.EnsureAsync(await admin.GetAsync("/api/plex-users"), HttpStatusCode.OK);
            Assert.All(listed.EnumerateArray(), u => Assert.Equal(value, u.GetProperty("included").GetBoolean()));
        }
    }
}
