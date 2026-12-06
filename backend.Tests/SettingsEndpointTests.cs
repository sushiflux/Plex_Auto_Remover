using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlexAutoRemover.Security;

namespace PlexAutoRemover.Tests;

public sealed class SettingsEndpointTests
{
    private static object Body(string? plexUrl, string? plexToken) => new
    {
        plexUrl,
        plexToken,
        inactivityDays = 120,
        scanIntervalDays = 7,
        dryRun = true,
        autoDeleteOnScan = false,
        deleteEmptyFolders = true
    };

    private static Task<string> StoredTokenAsync(AppFactory app) => app.WithDbAsync(async db =>
    {
        var s = await db.Settings.SingleAsync(TestContext.Current.CancellationToken);
        await using var scope = app.Services.CreateAsyncScope();
        return scope.ServiceProvider.GetRequiredService<SecretProtector>().Reveal(s.PlexTokenProtected, "token");
    });

    [Theory]
    [InlineData("http://attacker.example:32400")] // other host
    [InlineData("http://192.0.2.10:32401")]       // other port
    [InlineData("https://192.0.2.10:32400")]      // other scheme
    public async Task ChangedPlexOrigin_WithoutNewToken_IsRefused_AndNothingIsStored(string newUrl)
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", Body("http://192.0.2.10:32400", "OWNER-TOKEN")), HttpStatusCode.OK);

        var body = await TestSession.ExpectErrorAsync(await admin.PutAsync("/api/settings", Body(newUrl, "")),
            HttpStatusCode.BadRequest, "plex_token_required");

        Assert.Equal("plexToken", body.GetProperty("field").GetString());
        Assert.Equal("Neue Plex-Adresse: Bitte das Plex-Token erneut eintragen.", body.GetProperty("message").GetString());
        var url = await app.WithDbAsync(db => db.Settings.Select(s => s.PlexUrl).SingleAsync(TestContext.Current.CancellationToken));
        Assert.Equal("http://192.0.2.10:32400", url);
        Assert.Equal("OWNER-TOKEN", await StoredTokenAsync(app));
    }

    [Fact]
    public async Task ChangedPlexOrigin_WithNewToken_IsSaved()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", Body("http://192.0.2.10:32400", "OWNER-TOKEN")), HttpStatusCode.OK);

        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", Body("http://192.0.2.20:32400", "NEW-TOKEN")), HttpStatusCode.OK);

        Assert.Equal("NEW-TOKEN", await StoredTokenAsync(app));
    }

    [Theory]
    [InlineData("http://192.0.2.10:32400")]       // unchanged
    [InlineData("http://192.0.2.10:32400/plex/")] // same origin, other base path
    [InlineData(null)]                            // URL not sent
    public async Task SameOrigin_KeepsTheStoredToken_WithoutAskingAgain(string? url)
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", Body("http://192.0.2.10:32400", "OWNER-TOKEN")), HttpStatusCode.OK);

        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", Body(url, "")), HttpStatusCode.OK);

        Assert.Equal("OWNER-TOKEN", await StoredTokenAsync(app));
    }

    [Fact]
    public async Task FirstPlexUrl_WithoutAnyStoredToken_IsAccepted()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", Body("http://192.0.2.10:32400", "")), HttpStatusCode.OK);
    }
}
