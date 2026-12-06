using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Deletion;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Tests;

/// <summary>
/// A Plex server stand-in for the deletion re-check: items per token, history per item, recorded DELETE calls and
/// hooks to change state while a batch runs. plex.tv requests go to <see cref="PlexTv"/>.
/// </summary>
internal sealed class FakePlexServer
{
    public const string OwnerToken = "OWNER-TOKEN";
    public const string Origin = "http://192.0.2.10:32400";

    /// <summary>token → ratingKey → metadata JSON object (without the MediaContainer).</summary>
    public Dictionary<string, Dictionary<string, string>> Items { get; } = new() { [OwnerToken] = [] };

    /// <summary>ratingKey → history entries as JSON objects.</summary>
    public Dictionary<string, List<string>> History { get; } = [];

    public List<string> Deleted { get; } = [];
    public List<HttpRequestMessage> Requests { get; } = [];

    /// <summary>Runs before a metadata request for the given ratingKey is answered (owner token only).</summary>
    public Dictionary<string, Action> BeforeMetadata { get; } = [];

    /// <summary>Overrides the answer for a request (return null to fall through).</summary>
    public Func<HttpRequestMessage, HttpResponseMessage?>? Override { get; set; }

    public Func<HttpRequestMessage, HttpResponseMessage>? PlexTv { get; set; }

    public RecordingHandler Handler { get; }

    public FakePlexServer() => Handler = new RecordingHandler(Route);

    public static long DaysAgo(int days) => DateTimeOffset.UtcNow.AddDays(-days).ToUnixTimeSeconds();

    public static string Movie(string key, string title, string guid, int addedDaysAgo = 400, string section = "1",
        long viewOffset = 0, string file = "", long size = 3000) =>
        $$"""
        {"ratingKey":"{{key}}","guid":"{{guid}}","title":"{{title}}","type":"movie","addedAt":{{DaysAgo(addedDaysAgo)}},
         "librarySectionID":"{{section}}","viewOffset":{{viewOffset}},
         "Media":[{"Part":[{"file":"{{(file.Length > 0 ? file : $"/data/movies/{title}.mkv")}}","size":{{size}}}]}]}
        """;

    public static string Play(string key, int accountId, int daysAgo) =>
        $$"""{"ratingKey":"{{key}}","accountID":{{accountId}},"viewedAt":{{DaysAgo(daysAgo)}}}""";

    private HttpResponseMessage Route(HttpRequestMessage r)
    {
        Requests.Add(r);
        if (r.RequestUri!.Host != "192.0.2.10")
            return PlexTv?.Invoke(r) ?? new HttpResponseMessage(HttpStatusCode.NotFound);
        if (Override?.Invoke(r) is { } overridden)
            return overridden;

        var path = r.RequestUri.AbsolutePath;
        var token = r.Headers.GetValues("X-Plex-Token").Single();
        if (path == "/")
            return RecordingHandler.Json("""{"MediaContainer":{"machineIdentifier":"m1","allowMediaDeletion":true}}""");
        if (path == "/library/sections")
            return RecordingHandler.Json("""{"MediaContainer":{"Directory":[{"key":"1","title":"Filme","type":"movie","Location":[{"path":"/data/movies"}]}]}}""");
        if (path.StartsWith("/library/sections/", StringComparison.Ordinal) && path.EndsWith("/refresh", StringComparison.Ordinal))
            return new HttpResponseMessage(HttpStatusCode.OK);
        if (path == "/status/sessions/history/all")
        {
            var id = System.Web.HttpUtility.ParseQueryString(r.RequestUri.Query)["metadataItemID"] ?? "";
            var entries = History.GetValueOrDefault(id) ?? [];
            return RecordingHandler.Json("{\"MediaContainer\":{\"size\":" + entries.Count + ",\"totalSize\":" + entries.Count + ",\"Metadata\":[" + string.Join(",", entries) + "]}}");
        }

        const string prefix = "/library/metadata/";
        if (path.StartsWith(prefix, StringComparison.Ordinal))
        {
            var key = path[prefix.Length..];
            if (r.Method == HttpMethod.Delete)
            {
                Deleted.Add(key);
                return new HttpResponseMessage(HttpStatusCode.OK);
            }
            if (token == OwnerToken && BeforeMetadata.TryGetValue(key, out var hook))
                hook();
            return Items.TryGetValue(token, out var items) && items.TryGetValue(key, out var json)
                ? RecordingHandler.Json("{\"MediaContainer\":{\"size\":1,\"Metadata\":[" + json + "]}}")
                : new HttpResponseMessage(HttpStatusCode.NotFound);
        }
        return new HttpResponseMessage(HttpStatusCode.NotFound);
    }
}

/// <summary>DeletionService on a real SQLite database (all migrations) with a fake Plex server.</summary>
internal sealed class DeletionHarness : IAsyncDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "par-del-" + Guid.NewGuid().ToString("N"));

    public FakePlexServer Plex { get; } = new();
    public FakeFileSystem Files { get; } = new();
    public SecretProtector Secrets { get; } = new(new EphemeralDataProtectionProvider());
    public DbContextOptions<AppDbContext> Options { get; }

    private DeletionHarness()
    {
        Directory.CreateDirectory(_dir);
        Options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite($"Data Source={Path.Combine(_dir, "t.db")};Pooling=False").Options;
    }

    public static async Task<DeletionHarness> CreateAsync(Action<AppSettings>? configure = null, bool withOwner = true)
    {
        var h = new DeletionHarness();
        await using var db = h.NewDb();
        await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, TestContext.Current.CancellationToken);
        var s = await db.Settings.SingleAsync(TestContext.Current.CancellationToken);
        s.PlexUrl = FakePlexServer.Origin;
        s.PlexTokenProtected = h.Secrets.Protect(FakePlexServer.OwnerToken);
        s.InactivityDays = 30;
        s.DryRun = false;
        s.DeletionMethod = DeletionMethods.Plex;
        s.PerUserStateEnabled = false;
        s.WatchlistProtection = false;
        s.ProtectInProgress = true;
        configure?.Invoke(s);
        if (withOwner)
            db.PlexAccounts.Add(new PlexAccount { AccountId = 1, Name = "owner", Kind = PlexAccountKinds.Owner, Included = true, ViewCount = 1 });
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        return h;
    }

    public AppDbContext NewDb() => new(Options);

    public async Task<int> AddCandidateAsync(string key, string title, string guid, string type = "movie", string section = "1")
    {
        await using var db = NewDb();
        var c = new MediaCandidate
        {
            PlexRatingKey = key, PlexGuid = guid, Title = title, MediaType = type, LibrarySectionId = section, LibraryTitle = "Filme",
            Status = CandidateStatus.Pending, AddedAt = DateTimeOffset.UtcNow.AddDays(-400), DetectedAt = DateTimeOffset.UtcNow,
            FilePath = $"/data/movies/{title}.mkv"
        };
        db.Candidates.Add(c);
        await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        return c.Id;
    }

    /// <summary>Adds a candidate and the matching owner-visible movie in Plex (old, never watched: it qualifies).</summary>
    public async Task<int> AddQualifyingMovieAsync(string key, string title, string section = "1")
    {
        var guid = "plex://movie/" + key;
        Plex.Items[FakePlexServer.OwnerToken][key] = FakePlexServer.Movie(key, title, guid, section: section);
        return await AddCandidateAsync(key, title, guid, section: section);
    }

    public DeletionService Service(AppDbContext db)
    {
        var factory = new FakeHttpClientFactory(Plex.Handler);
        var info = new AppInfo("v-test", "");
        var plex = new PlexClient(factory, info);
        var plexTv = new PlexTvClient(factory, info);
        var activity = new ActivityLogger(db, Options, new HttpContextAccessor());
        var accounts = new PlexAccountService(db, plex, plexTv, Secrets, NullLogger<PlexAccountService>.Instance);
        return new DeletionService(db, plex, accounts, new WatchlistService(plexTv), new SettingsReader(Secrets), Files, activity,
            NullLogger<DeletionService>.Instance);
    }

    public async Task<DeletionBatchResult> DeleteAsync(params int[] ids)
    {
        await using var db = NewDb();
        return await Service(db).ExecuteAsync(ids, null, TestContext.Current.CancellationToken);
    }

    public async Task<MediaCandidate> CandidateAsync(int id)
    {
        await using var db = NewDb();
        return await db.Candidates.AsNoTracking().SingleAsync(c => c.Id == id, TestContext.Current.CancellationToken);
    }

    public async Task<List<DeletionLog>> LogsAsync()
    {
        await using var db = NewDb();
        return await db.DeletionLogs.AsNoTracking().OrderBy(l => l.Id).ToListAsync(TestContext.Current.CancellationToken);
    }

    public async ValueTask DisposeAsync()
    {
        SqliteConnection.ClearAllPools();
        await Task.Yield();
        try { Directory.Delete(_dir, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}

public sealed class DeletionServiceTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task QualifyingMovie_IsDeletedThroughPlex()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");

        var result = await h.DeleteAsync(id);

        Assert.Equal(1, result.SucceededCount);
        Assert.Equal(["101"], h.Plex.Deleted);
        Assert.Equal(CandidateStatus.Deleted, (await h.CandidateAsync(id)).Status);
    }

    // ---- deletion-1: account snapshot at re-validation

    [Fact]
    public async Task Batch_IsRefused_WhenNoPlexAccountIsKnown()
    {
        await using var h = await DeletionHarness.CreateAsync(withOwner: false);
        var id = await h.AddQualifyingMovieAsync("101", "Old");

        var ex = await Assert.ThrowsAsync<ApiException>(() => h.DeleteAsync(id));

        Assert.Equal("scan_required", ex.Code);
        Assert.Empty(h.Plex.Deleted);
        Assert.Empty(h.Plex.Requests);
        Assert.Equal(CandidateStatus.Pending, (await h.CandidateAsync(id)).Status);
    }

    [Fact]
    public async Task Batch_IsRefused_WhenTheOwnerAccountIsUnknown()
    {
        await using var h = await DeletionHarness.CreateAsync(withOwner: false);
        await using (var db = h.NewDb())
        {
            db.PlexAccounts.Add(new PlexAccount { AccountId = 7, Name = "anna", Kind = PlexAccountKinds.Shared, Included = true });
            await db.SaveChangesAsync(Ct);
        }
        var id = await h.AddQualifyingMovieAsync("101", "Old");

        var ex = await Assert.ThrowsAsync<ApiException>(() => h.DeleteAsync(id));
        Assert.Equal("scan_required", ex.Code);
        Assert.Empty(h.Plex.Deleted);
    }

    [Fact]
    public async Task PlayByAccountMissingFromTheTable_ProtectsTheItem()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.History["101"] = [FakePlexServer.Play("101", 42, 1)]; // a friend who joined after the last scan

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        Assert.Equal("recently_watched", Assert.Single(result.Skipped).Code);
    }

    [Fact]
    public async Task OwnerPlayFromHistory_ProtectsTheItem()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.History["101"] = [FakePlexServer.Play("101", 1, 2)];

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        Assert.Equal("recently_watched", Assert.Single(result.Skipped).Code);
    }

    // ---- deletion-2: the ratingKey must still mean the same item

    [Theory]
    [InlineData("plex://show/other", "show", "Old")]   // GUID and type differ
    [InlineData("plex://movie/101", "movie", "Other")] // title differs
    [InlineData("plex://movie/999", "movie", "Old")]   // GUID differs
    public async Task ChangedItemBehindTheRatingKey_FailsAndIsNotDeleted(string guid, string type, string title)
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddCandidateAsync("101", "Old", "plex://movie/101");
        h.Plex.Items[FakePlexServer.OwnerToken]["101"] = FakePlexServer.Movie("101", title, guid).Replace("\"type\":\"movie\"", $"\"type\":\"{type}\"");

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        var error = Assert.Single(result.Errors);
        Assert.Equal("plex_item_changed", error.Code);
        Assert.Contains("101", error.Message);
        Assert.Equal(CandidateStatus.Pending, (await h.CandidateAsync(id)).Status);
    }

    // ---- deletion-3: progress is saved per item

    [Fact]
    public async Task BrokenResponseBody_IsAPerItemError_AndEarlierDeletionsAreKept()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var first = await h.AddQualifyingMovieAsync("101", "First");
        var second = await h.AddQualifyingMovieAsync("102", "Second");
        h.Plex.Override = r => r.RequestUri!.AbsolutePath == "/library/metadata/102" && r.Method == HttpMethod.Get
            ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new BrokenContent() }
            : null;

        var result = await h.DeleteAsync(first, second);

        Assert.Equal(["101"], h.Plex.Deleted);
        Assert.Equal("plex_unreachable", Assert.Single(result.Errors).Code);
        Assert.Equal(CandidateStatus.Deleted, (await h.CandidateAsync(first)).Status);
    }

    [Fact]
    public async Task UnexpectedFailureMidBatch_KeepsStatusAndLogOfItemsAlreadyDeleted()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var first = await h.AddQualifyingMovieAsync("101", "First");
        var second = await h.AddQualifyingMovieAsync("102", "Second");
        h.Plex.BeforeMetadata["102"] = () => throw new InvalidOperationException("boom");

        await Assert.ThrowsAsync<InvalidOperationException>(() => h.DeleteAsync(first, second));

        Assert.Equal(["101"], h.Plex.Deleted);
        Assert.Equal(CandidateStatus.Deleted, (await h.CandidateAsync(first)).Status);
        var log = Assert.Single(await h.LogsAsync());
        Assert.Equal(DeletionOutcomes.Deleted, log.Outcome);
        Assert.Equal("101", log.PlexRatingKey);
    }

    [Fact]
    public async Task CancellationMidBatch_KeepsTheAuditOfItemsAlreadyDeleted()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var first = await h.AddQualifyingMovieAsync("101", "First");
        var second = await h.AddQualifyingMovieAsync("102", "Second");
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        // The client goes away while the second item is being checked (closed tab, shutdown).
        h.Plex.BeforeMetadata["102"] = cts.Cancel;

        await using (var db = h.NewDb())
        {
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => h.Service(db).ExecuteAsync([first, second], null, cts.Token));
        }

        Assert.Equal(["101"], h.Plex.Deleted);
        Assert.Equal(CandidateStatus.Deleted, (await h.CandidateAsync(first)).Status);
        Assert.Single(await h.LogsAsync());
    }

    // ---- deletion-4: "keep" while the batch runs

    [Fact]
    public async Task ItemKeptWhileTheBatchRuns_IsNotDeleted_AndStaysKept()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var first = await h.AddQualifyingMovieAsync("101", "First");
        var second = await h.AddQualifyingMovieAsync("102", "Second");
        h.Plex.BeforeMetadata["102"] = () =>
        {
            // What POST /candidates/{id}/keep does, from another request.
            using var other = h.NewDb();
            other.Candidates.Single(c => c.Id == second).Status = CandidateStatus.Kept;
            other.Whitelist.Add(new WhitelistEntry { PlexRatingKey = "102", PlexGuid = "plex://movie/102", Title = "Second", MediaType = "movie", Reason = "x", CreatedAt = DateTimeOffset.UtcNow });
            other.SaveChanges();
        };

        var result = await h.DeleteAsync(first, second);

        Assert.Equal(["101"], h.Plex.Deleted);
        Assert.Equal("whitelisted", Assert.Single(result.Skipped).Code);
        Assert.Equal(CandidateStatus.Kept, (await h.CandidateAsync(second)).Status);
    }

    // ---- deletion-5: excluded libraries

    [Fact]
    public async Task CandidateFromALibraryExcludedSinceTheScan_IsSkipped()
    {
        await using var h = await DeletionHarness.CreateAsync(s => s.ExcludedLibrariesJson = """["2"]""");
        var id = await h.AddQualifyingMovieAsync("101", "Kinderfilm", section: "2");

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        Assert.Equal("library_excluded", Assert.Single(result.Skipped).Code);
        Assert.Equal(CandidateStatus.Skipped, (await h.CandidateAsync(id)).Status);
    }

    [Fact]
    public async Task ItemMovedIntoAnExcludedLibrary_IsSkipped()
    {
        await using var h = await DeletionHarness.CreateAsync(s => s.ExcludedLibrariesJson = """["2"]""");
        var id = await h.AddCandidateAsync("101", "Old", "plex://movie/101", section: "1");
        h.Plex.Items[FakePlexServer.OwnerToken]["101"] = FakePlexServer.Movie("101", "Old", "plex://movie/101", section: "2");

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        Assert.Equal("library_excluded", Assert.Single(result.Skipped).Code);
    }

    // ---- deletion-6: unreadable per-user state must not drop in-progress protection

    private static async Task<DeletionHarness> WithSharedUserAsync()
    {
        var h = await DeletionHarness.CreateAsync(s => s.PerUserStateEnabled = true);
        await using var db = h.NewDb();
        db.PlexAccounts.Add(new PlexAccount { AccountId = 7, Name = "anna", Kind = PlexAccountKinds.Shared, Included = true, PlexTvUserId = 555, ViewCount = 3 });
        await db.SaveChangesAsync(Ct);
        return h;
    }

    private static HttpResponseMessage SharedServers() => new(HttpStatusCode.OK)
    {
        Content = new StringContent("""<MediaContainer><SharedServer userID="555" accessToken="ANNA-TOKEN" /></MediaContainer>""", Encoding.UTF8, "application/xml")
    };

    [Fact]
    public async Task UserStateRequestFails_ItemIsNotDeleted()
    {
        await using var h = await WithSharedUserAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.PlexTv = _ => SharedServers();
        h.Plex.Override = r => r.Headers.GetValues("X-Plex-Token").Single() == "ANNA-TOKEN"
            ? new HttpResponseMessage(HttpStatusCode.InternalServerError)
            : null;

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        var error = Assert.Single(result.Errors);
        Assert.Equal("user_state_unavailable", error.Code);
        Assert.Contains("anna", error.Message);
    }

    [Fact]
    public async Task UserTokensUnavailableFromPlexTv_ItemIsNotDeleted()
    {
        await using var h = await WithSharedUserAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.PlexTv = _ => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        Assert.Equal("user_state_unavailable", Assert.Single(result.Errors).Code);
    }

    [Fact]
    public async Task UserStateUnreadable_ButInProgressProtectionOff_IsDeleted()
    {
        await using var h = await WithSharedUserAsync();
        await using (var db = h.NewDb())
        {
            (await db.Settings.SingleAsync(Ct)).ProtectInProgress = false;
            await db.SaveChangesAsync(Ct);
        }
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.PlexTv = _ => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

        var result = await h.DeleteAsync(id);

        Assert.Equal(["101"], h.Plex.Deleted);
        Assert.Equal(1, result.SucceededCount);
    }

    [Fact]
    public async Task UserInProgress_ReadWithTheirToken_ProtectsTheItem()
    {
        await using var h = await WithSharedUserAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.PlexTv = _ => SharedServers();
        h.Plex.Items["ANNA-TOKEN"] = new() { ["101"] = FakePlexServer.Movie("101", "Old", "plex://movie/101", viewOffset: 60_000) };

        var result = await h.DeleteAsync(id);

        Assert.Empty(h.Plex.Deleted);
        Assert.Equal("in_progress", Assert.Single(result.Skipped).Code);
    }

    /// <summary>Headers arrive, then reading the body fails (connection dropped).</summary>
    private sealed class BrokenContent : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, System.Net.TransportContext? context) =>
            throw new IOException("connection reset");

        protected override Task<Stream> CreateContentReadStreamAsync() => Task.FromResult<Stream>(new BrokenStream());

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }

    private sealed class BrokenStream : MemoryStream
    {
        public override int Read(byte[] buffer, int offset, int count) => throw new IOException("connection reset");
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) => throw new IOException("connection reset");
        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) => throw new IOException("connection reset");
    }
}
