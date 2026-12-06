using System.Net;
using System.Text;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Tests;

/// <summary>
/// Parsing of plex.tv answers. The XML shapes follow the attribute names python-plexapi reads (myplex.py); they are
/// constructed, not recorded from plex.tv.
/// </summary>
public class PlexTvClientTests
{
    private static (PlexTvClient Client, RecordingHandler Handler) Create(Func<HttpRequestMessage, HttpResponseMessage> route)
    {
        var handler = new RecordingHandler(route);
        return (new PlexTvClient(new FakeHttpClientFactory(handler), new AppInfo("v-test", "")), handler);
    }

    private static HttpResponseMessage Xml(string xml, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(xml, Encoding.UTF8, "application/xml") };

    [Fact]
    public async Task Users_AreParsed_WithUuidFromAvatarWhenMissing()
    {
        var (client, handler) = Create(_ => Xml("""
            <MediaContainer friendlyName="myPlex" size="2">
              <User id="7" title="Anna" username="anna" thumb="https://plex.tv/users/abc777/avatar?c=1" home="1" protected="1" />
              <User id="555" uuid="u555" title="Bob" username="bob" home="0" protected="0"><Server id="1" /></User>
            </MediaContainer>
            """));

        var users = await client.GetUsersAsync("OWNER", "cid", TestContext.Current.CancellationToken);

        Assert.Equal(2, users.Count);
        Assert.Equal(new PlexTvUser(7, "abc777", "anna", "Anna", true, true), users[0]);
        Assert.Equal("u555", users[1].Uuid);
        var req = handler.Requests.Single();
        Assert.Equal("https://plex.tv/api/users/", req.RequestUri!.AbsoluteUri);
        Assert.Equal("OWNER", req.Headers.GetValues("X-Plex-Token").Single());
        Assert.Equal("cid", req.Headers.GetValues("X-Plex-Client-Identifier").Single());
        Assert.Equal(AppInfo.ProductName, req.Headers.GetValues("X-Plex-Product").Single());
    }

    [Fact]
    public async Task SharedServerTokens_AreMappedByUserId()
    {
        var (client, handler) = Create(_ => Xml("""
            <MediaContainer>
              <SharedServer id="1" username="bob" userID="555" accessToken="TOKEN-555" />
              <SharedServer id="2" username="x" userID="0" accessToken="ignored" />
            </MediaContainer>
            """));

        var tokens = await client.GetSharedServerTokensAsync("OWNER", "cid", "abc123", TestContext.Current.CancellationToken);
        Assert.Equal("TOKEN-555", tokens[555]);
        Assert.Single(tokens);
        Assert.Equal("https://plex.tv/api/servers/abc123/shared_servers", handler.Requests.Single().RequestUri!.AbsoluteUri);
    }

    [Fact]
    public async Task SwitchHomeUser_PostsPin_AndRejectedPinGivesNull()
    {
        var (client, handler) = Create(r => r.RequestUri!.Query.Contains("pin=0000")
            ? Xml("<error/>", HttpStatusCode.Unauthorized)
            : Xml("""<user id="7" authenticationToken="USER-AUTH" />"""));

        Assert.Equal("USER-AUTH", await client.SwitchHomeUserAsync("OWNER", "cid", 7, "1234", TestContext.Current.CancellationToken));
        Assert.Null(await client.SwitchHomeUserAsync("OWNER", "cid", 7, "0000", TestContext.Current.CancellationToken));
        Assert.Equal(HttpMethod.Post, handler.Requests[0].Method);
        Assert.Equal("https://plex.tv/api/home/users/7/switch?pin=1234", handler.Requests[0].RequestUri!.AbsoluteUri);
    }

    [Fact]
    public async Task ServerAccessToken_IsPickedByMachineIdentifier()
    {
        var (client, handler) = Create(_ => Xml("""
            <resources>
              <resource name="Other" clientIdentifier="zzz" accessToken="WRONG" provides="server" />
              <resource name="Tower" clientIdentifier="abc123" accessToken="SERVER-TOKEN" provides="server" />
            </resources>
            """));

        Assert.Equal("SERVER-TOKEN", await client.GetServerAccessTokenAsync("USER-AUTH", "cid", "abc123", TestContext.Current.CancellationToken));
        Assert.Equal("USER-AUTH", handler.Requests.Single().Headers.GetValues("X-Plex-Token").Single());
    }

    [Fact]
    public async Task OwnerWatchlist_IsPaged_AndReducedToAgentIds()
    {
        var (client, handler) = Create(r =>
        {
            var start = int.Parse(r.Headers.GetValues("X-Plex-Container-Start").Single());
            return start == 0
                ? Xml("""<MediaContainer totalSize="3"><Video guid="plex://movie/m1" type="movie"/><Directory guid="plex://show/s1" type="show"/></MediaContainer>""")
                : Xml("""<MediaContainer totalSize="3"><Video guid="plex://movie/m2" type="movie"/></MediaContainer>""");
        });

        var ids = await client.GetOwnerWatchlistAsync("OWNER", "cid", TestContext.Current.CancellationToken);
        Assert.Equal(["m1", "m2", "s1"], ids.Order());
        Assert.Equal(2, handler.Requests.Count);
        Assert.StartsWith("https://discover.provider.plex.tv/library/sections/watchlist/all", handler.Requests[0].RequestUri!.AbsoluteUri);
    }

    [Fact]
    public async Task UserWatchlist_FollowsCursor_AndPrivateGivesNull()
    {
        var calls = 0;
        var (client, handler) = Create(r =>
        {
            var body = r.Content!.ReadAsStringAsync().Result;
            if (body.Contains("\"uuid\":\"private\""))
                return RecordingHandler.Json("""{"data":null,"errors":[{"message":"User not found: private"}]}""");
            calls++;
            return body.Contains("\"after\":null")
                ? RecordingHandler.Json("""{"data":{"user":{"watchlist":{"nodes":[{"id":"m1"}],"pageInfo":{"hasNextPage":true,"endCursor":"c1"}}}}}""")
                : RecordingHandler.Json("""{"data":{"user":{"watchlist":{"nodes":[{"id":"m2"}],"pageInfo":{"hasNextPage":false,"endCursor":null}}}}}""");
        });

        var ids = await client.GetUserWatchlistAsync("OWNER", "cid", "uuid-7", TestContext.Current.CancellationToken);
        Assert.Equal(["m1", "m2"], ids!.Order());
        Assert.Equal(2, calls);
        Assert.Equal("https://community.plex.tv/api", handler.Requests[0].RequestUri!.AbsoluteUri);

        Assert.Null(await client.GetUserWatchlistAsync("OWNER", "cid", "private", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Unauthorized_IsAPlexTvException_WithGermanMessage()
    {
        var (client, _) = Create(_ => Xml("<error/>", HttpStatusCode.Unauthorized));
        var ex = await Assert.ThrowsAsync<PlexTvException>(() => client.GetOwnerAsync("BAD", "cid", TestContext.Current.CancellationToken));
        Assert.Equal(401, ex.StatusCode);
        Assert.Contains("plex.tv lehnt die Anmeldung ab", ex.Message);
    }

    [Fact]
    public async Task Xml_WithDtd_IsRejected()
    {
        var (client, _) = Create(_ => Xml("""<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e "boom">]><user id="&e;" />"""));
        await Assert.ThrowsAsync<PlexTvException>(() => client.GetOwnerAsync("OWNER", "cid", TestContext.Current.CancellationToken));
    }
}
