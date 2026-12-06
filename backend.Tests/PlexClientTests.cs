using System.Net;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Tests;

public class PlexUriTests
{
    private static readonly Uri Base = new("http://192.168.1.10:32400/");

    [Theory]
    [InlineData("/library/metadata/123/thumb/1700000000", true)]
    [InlineData("/library/metadata/123/thumb", true)]
    [InlineData("/library/metadata/123/art/99", true)]
    [InlineData("/https://evil/x", false)]
    [InlineData("//evil.example/x", false)]
    [InlineData("https://evil.example/library/metadata/1/thumb", false)]
    [InlineData("/library/metadata/123/thumb/1?X-Plex-Token=x", false)]
    [InlineData("/library/metadata/123/thumb/1\n", false)]
    [InlineData("/library/metadata/../../accounts", false)]
    [InlineData("/library/metadata/abc/thumb", false)]
    [InlineData("/photo/:/transcode?url=http://evil", false)]
    [InlineData("", false)]
    public void ThumbPathValidation(string path, bool expected) =>
        Assert.Equal(expected, PlexUri.IsValidThumbPath(path));

    [Theory]
    [InlineData("/https://evil/x")]
    [InlineData("//evil.example/x")]
    [InlineData("/library/../accounts")]
    [InlineData("library/sections")]
    [InlineData("/library/sections?x=1")]
    public void Build_RejectsPathsThatCouldChangeTheTarget(string path) =>
        Assert.Throws<OutboundHostViolationException>(() => PlexUri.Build(Base, path));

    [Fact]
    public void Build_KeepsConfiguredOrigin_AndBasePath()
    {
        var uri = PlexUri.Build(new Uri("https://plex.example.lan:8443/plex/"), "/library/sections", [new("type", "1"), new("a b", "c&d")]);
        Assert.Equal("https://plex.example.lan:8443/plex/library/sections?type=1&a%20b=c%26d", uri.AbsoluteUri);
    }

    [Fact]
    public void Build_WorksForIpv6()
    {
        var uri = PlexUri.Build(new Uri("http://[fd00::10]:32400/"), "/");
        Assert.Equal("http://[fd00::10]:32400/", uri.AbsoluteUri);
    }

    [Fact]
    public void AssertSameOrigin_ThrowsForForeignHostPortOrScheme()
    {
        PlexUri.AssertSameOrigin(Base, new Uri("http://192.168.1.10:32400/x"));
        Assert.Throws<OutboundHostViolationException>(() => PlexUri.AssertSameOrigin(Base, new Uri("http://evil/x")));
        Assert.Throws<OutboundHostViolationException>(() => PlexUri.AssertSameOrigin(Base, new Uri("http://192.168.1.10:32401/x")));
        Assert.Throws<OutboundHostViolationException>(() => PlexUri.AssertSameOrigin(Base, new Uri("https://192.168.1.10:32400/x")));
    }

    [Theory]
    [InlineData("http://192.168.1.10:32400", true)]
    [InlineData("https://plex.local", true)]
    [InlineData("file:///etc/passwd", false)]
    [InlineData("ftp://host", false)]
    [InlineData("http://user:pw@host:32400", false)]
    [InlineData("http://host:32400/?X-Plex-Token=a", false)]
    [InlineData("192.168.1.10:32400", false)]
    [InlineData("", false)]
    public void ServerUrlValidation(string url, bool expected) =>
        Assert.Equal(expected, PlexUri.TryParseServerUrl(url, out _, out _));
}

public class PlexClientTests
{
    private static readonly PlexServerConnection Conn = new(new Uri("http://192.168.1.10:32400/"), "OWNER-TOKEN", "client-id");

    private static (PlexClient Client, RecordingHandler Handler) Create(Func<HttpRequestMessage, HttpResponseMessage> route)
    {
        var handler = new RecordingHandler(route);
        return (new PlexClient(new FakeHttpClientFactory(handler), new AppInfo("v-test", "")), handler);
    }

    private static int Start(HttpRequestMessage r) =>
        int.Parse(r.Headers.GetValues("X-Plex-Container-Start").Single());

    [Fact]
    public async Task History_IsPagedUntilTotalSize_AndKeepsAccountIds()
    {
        var (client, handler) = Create(r => RecordingHandler.Json(Fixtures.Read($"history-page-{Start(r)}.json")));

        var entries = await client.GetHistoryAsync(Conn, null, TestContext.Current.CancellationToken);

        Assert.Equal(5, entries.Count);
        Assert.Equal([0, 2, 4], handler.Requests.Select(Start));
        Assert.All(handler.Requests, r => Assert.Contains("sort=viewedAt%3Adesc", r.RequestUri!.Query));
        Assert.Equal([7, 1, 7, 12, 1], entries.Select(e => e.AccountId));
        Assert.Equal("101", entries[4].RatingKey); // taken from "key" when ratingKey is missing
        Assert.Equal("3001", entries[0].GrandparentRatingKey);
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1761000000), entries[2].ViewedAt); // string timestamp
    }

    [Fact]
    public async Task History_ForOneItem_PassesMetadataItemId()
    {
        var (client, handler) = Create(_ => RecordingHandler.Json("""{"MediaContainer":{"size":0,"totalSize":0}}"""));
        var entries = await client.GetHistoryAsync(Conn, "3001", TestContext.Current.CancellationToken);
        Assert.Empty(entries);
        Assert.Contains("metadataItemID=3001", handler.Requests.Single().RequestUri!.Query);
    }

    [Fact]
    public async Task History_Failure_IsFatal()
    {
        var (client, _) = Create(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError));
        var ex = await Assert.ThrowsAsync<ApiException>(() => client.GetHistoryAsync(Conn, null, TestContext.Current.CancellationToken));
        Assert.Equal("plex_history_unavailable", ex.Code);
    }

    [Fact]
    public async Task EveryRequest_GoesToTheConfiguredServer_WithTheToken()
    {
        var (client, handler) = Create(r => RecordingHandler.Json(
            r.RequestUri!.AbsolutePath.Contains("/history/") ? Fixtures.Read($"history-page-{Start(r)}.json") : Fixtures.Read("movie-metadata.json")));

        await client.GetHistoryAsync(Conn, null, TestContext.Current.CancellationToken);
        await client.GetMetadataAsync(Conn, "101", TestContext.Current.CancellationToken);

        Assert.All(handler.Requests, r =>
        {
            Assert.Equal("192.168.1.10", r.RequestUri!.Host);
            Assert.Equal(32400, r.RequestUri.Port);
            Assert.Equal("OWNER-TOKEN", r.Headers.GetValues("X-Plex-Token").Single());
        });
    }

    [Fact]
    public async Task Thumb_WithForeignPath_SendsNothing()
    {
        var (client, handler) = Create(_ => new HttpResponseMessage(HttpStatusCode.OK));
        var result = await client.GetThumbAsync(Conn, "/https://evil/x", TestContext.Current.CancellationToken);
        Assert.Null(result);
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Thumb_ValidPath_IsFetchedFromConfiguredHost_AndSizeCapped()
    {
        var big = new byte[PlexClient.MaxThumbBytes + 1];
        var (client, handler) = Create(r =>
        {
            var content = new ByteArrayContent(r.RequestUri!.AbsolutePath.EndsWith("/2") ? big : [1, 2, 3]);
            content.Headers.ContentType = new("image/jpeg");
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = content };
        });

        var ok = await client.GetThumbAsync(Conn, "/library/metadata/1/thumb/1", TestContext.Current.CancellationToken);
        Assert.Equal([1, 2, 3], ok!.Value.Bytes);
        Assert.Equal("http://192.168.1.10:32400/library/metadata/1/thumb/1", handler.Requests[0].RequestUri!.AbsoluteUri);

        Assert.Null(await client.GetThumbAsync(Conn, "/library/metadata/1/thumb/2", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Metadata_ParsesAllPartsLabelsAndGuid_And404IsNull()
    {
        var (client, _) = Create(r => r.RequestUri!.AbsolutePath.EndsWith("/101")
            ? RecordingHandler.Json(Fixtures.Read("movie-metadata.json"))
            : new HttpResponseMessage(HttpStatusCode.NotFound));

        var item = await client.GetMetadataAsync(Conn, "101", TestContext.Current.CancellationToken);
        Assert.NotNull(item);
        Assert.Equal(3, item.Parts.Count);
        Assert.Equal(11500, item.FileSizeBytes);
        Assert.True(item.HasKeepLabel);
        Assert.True(item.InProgress);
        Assert.Equal("plex://movie/5d7768ba96b655001fdc0ee1", item.Guid);

        Assert.Null(await client.GetMetadataAsync(Conn, "999", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Delete_UsesDeleteOnTheMetadataItem()
    {
        var (client, handler) = Create(_ => new HttpResponseMessage(HttpStatusCode.OK));
        await client.DeleteMetadataAsync(Conn, "101", TestContext.Current.CancellationToken);
        var req = handler.Requests.Single();
        Assert.Equal(HttpMethod.Delete, req.Method);
        Assert.Equal("/library/metadata/101", req.RequestUri!.AbsolutePath);
    }

    [Fact]
    public async Task NonNumericIds_AreRejectedBeforeSending()
    {
        var (client, handler) = Create(_ => new HttpResponseMessage(HttpStatusCode.OK));
        await Assert.ThrowsAsync<OutboundHostViolationException>(() => client.DeleteMetadataAsync(Conn, "1/../../accounts", TestContext.Current.CancellationToken));
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task ServerInfo_ReadsAllowMediaDeletion()
    {
        var (client, _) = Create(_ => RecordingHandler.Json(
            """{"MediaContainer":{"friendlyName":"Tower","machineIdentifier":"abc123","allowMediaDeletion":false,"version":"1.43"}}"""));
        var info = await client.GetServerInfoAsync(Conn, TestContext.Current.CancellationToken);
        Assert.False(info.AllowMediaDeletion);
        Assert.Equal("abc123", info.MachineIdentifier);
    }

    [Fact]
    public void AgentId_FromGuid()
    {
        Assert.Equal("5d7768ba96b655001fdc0ee1", PlexTvClient.PlexAgentId("plex://movie/5d7768ba96b655001fdc0ee1"));
        Assert.Null(PlexTvClient.PlexAgentId("com.plexapp.agents.imdb://tt0111161?lang=en"));
        Assert.Equal("abc123", PlexTvClient.UuidFromThumb("https://plex.tv/users/abc123/avatar?c=1700000000"));
    }
}

public class OutboundHostGuardTests
{
    [Fact]
    public async Task Guard_RefusesHostsOutsideTheList()
    {
        var inner = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.OK));
        using var client = new HttpClient(new OutboundHostGuard(OutboundHostGuard.PlexTvHosts) { InnerHandler = inner });

        await client.GetAsync("https://plex.tv/api/v2/user", TestContext.Current.CancellationToken);
        await Assert.ThrowsAsync<OutboundHostViolationException>(() => client.GetAsync("https://evil.example/", TestContext.Current.CancellationToken));
        await Assert.ThrowsAsync<OutboundHostViolationException>(() => client.GetAsync("http://plex.tv/", TestContext.Current.CancellationToken));
        Assert.Single(inner.Requests);
    }
}
