using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace PlexAutoRemover.Services.Plex;

public sealed record PlexTvOwner(long Id, string? Uuid, string Username, string Title);

public sealed record PlexTvUser(long Id, string? Uuid, string Username, string Title, bool Home, bool Protected);

/// <summary>A failed plex.tv call. The message is German; <see cref="Notice"/> carries the same failure with code and params.</summary>
public sealed class PlexTvException(Notice notice, int? statusCode = null, Exception? inner = null) : Exception(notice.Message, inner)
{
    public Notice Notice { get; } = notice;
    public int? StatusCode { get; } = statusCode;
}

/// <summary>
/// plex.tv, discover.provider.plex.tv and community.plex.tv. Endpoints and parameters follow python-plexapi
/// (myplex.py) and Maintainerr (plex-api.service.ts); the URLs are fixed and the "plextv" HTTP client refuses any
/// other host (Security/OutboundHostGuard.cs).
/// </summary>
public sealed partial class PlexTvClient(IHttpClientFactory httpClientFactory, AppInfo appInfo)
{
    public const string HttpClientName = "plextv";
    private const string PlexTv = "https://plex.tv";
    private const string Discover = "https://discover.provider.plex.tv";
    private const string Community = "https://community.plex.tv/api";
    private const int WatchlistPageSize = 100;
    private const int MaxPages = 1_000;
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(20);

    // plex.tv answers HTTP 200 with this GraphQL error when it refuses to resolve a user (private watchlist or
    // unknown uuid); taken from Maintainerr's plex-api.constants.ts.
    private const string UnresolvedUserError = "User not found:";

    [GeneratedRegex(@"^[A-Za-z0-9]{1,128}\z", RegexOptions.CultureInvariant)]
    private static partial Regex MachineIdRegex();

    [GeneratedRegex(@"^https://plex\.tv/users/([0-9a-z]+)/avatar", RegexOptions.CultureInvariant)]
    private static partial Regex AvatarUuidRegex();

    public async Task<PlexTvOwner> GetOwnerAsync(string token, string clientId, CancellationToken ct = default)
    {
        var root = await GetXmlAsync($"{PlexTv}/api/v2/user", token, clientId, null, PlexActions.PlexTvReadOwner, ct);
        return new PlexTvOwner(
            ParseLong(Attr(root, "id")),
            NullIfEmpty(Attr(root, "uuid")),
            Attr(root, "username"),
            Attr(root, "title"));
    }

    /// <summary>Friends and Home users of the owner (https://plex.tv/api/users, XML, as in python-plexapi MyPlexAccount.users()).</summary>
    public async Task<IReadOnlyList<PlexTvUser>> GetUsersAsync(string token, string clientId, CancellationToken ct = default)
    {
        var root = await GetXmlAsync($"{PlexTv}/api/users/", token, clientId, null, PlexActions.PlexTvReadUsers, ct);
        return root.Elements()
            .Where(e => e.Name.LocalName == "User")
            .Select(u => new PlexTvUser(
                ParseLong(Attr(u, "id")),
                // Not every response carries a uuid attribute; Maintainerr reads it from the avatar URL instead.
                NullIfEmpty(Attr(u, "uuid")) ?? UuidFromThumb(Attr(u, "thumb")),
                Attr(u, "username"),
                Attr(u, "title"),
                Attr(u, "home") == "1",
                Attr(u, "protected") == "1"))
            .Where(u => u.Id > 0)
            .ToList();
    }

    /// <summary>Server access tokens of shared users (python-plexapi MyPlexUser.get_token): userID to accessToken.</summary>
    public async Task<IReadOnlyDictionary<long, string>> GetSharedServerTokensAsync(string token, string clientId, string machineIdentifier, CancellationToken ct = default)
    {
        RequireMachineId(machineIdentifier);
        var root = await GetXmlAsync($"{PlexTv}/api/servers/{machineIdentifier}/shared_servers", token, clientId, null, PlexActions.PlexTvReadShares, ct);
        var result = new Dictionary<long, string>();
        foreach (var el in root.Elements())
        {
            var userId = ParseLong(Attr(el, "userID"));
            var accessToken = Attr(el, "accessToken");
            if (userId > 0 && accessToken.Length > 0)
                result[userId] = accessToken;
        }
        return result;
    }

    /// <summary>
    /// Switches to a Home user (python-plexapi MyPlexAccount.switchHomeUser): POST /api/home/users/{id}/switch with an
    /// optional pin, returns that user's plex.tv authentication token. Returns null when plex.tv rejects the PIN.
    /// </summary>
    public async Task<string?> SwitchHomeUserAsync(string token, string clientId, long userId, string? pin, CancellationToken ct = default)
    {
        var url = $"{PlexTv}/api/home/users/{userId.ToString(CultureInfo.InvariantCulture)}/switch";
        if (!string.IsNullOrEmpty(pin))
            url += "?pin=" + Uri.EscapeDataString(pin);

        try
        {
            var root = await SendXmlAsync(HttpMethod.Post, url, token, clientId, PlexActions.PlexTvSwitchHomeUser, ct);
            var authToken = Attr(root, "authenticationToken");
            if (authToken.Length == 0)
                authToken = Attr(root, "authToken");
            return authToken.Length > 0 ? authToken : throw new PlexTvException(Notices.PlexTvNoSwitchToken.Create());
        }
        catch (PlexTvException ex) when (ex.StatusCode is 401 or 403)
        {
            return null;
        }
    }

    /// <summary>The access token a plex.tv account uses for this server, from its resource list (python-plexapi MyPlexResource).</summary>
    public async Task<string?> GetServerAccessTokenAsync(string userAuthToken, string clientId, string machineIdentifier, CancellationToken ct = default)
    {
        RequireMachineId(machineIdentifier);
        var root = await GetXmlAsync($"{PlexTv}/api/v2/resources?includeHttps=1&includeRelay=1&includeIPv6=1",
            userAuthToken, clientId, null, PlexActions.PlexTvReadUserAccess, ct);
        var resource = root.DescendantsAndSelf()
            .FirstOrDefault(e => e.Name.LocalName is "resource" or "Device" && Attr(e, "clientIdentifier") == machineIdentifier);
        var accessToken = resource is null ? string.Empty : Attr(resource, "accessToken");
        return accessToken.Length > 0 ? accessToken : null;
    }

    /// <summary>Plex agent ids on the owner's watchlist (python-plexapi MyPlexAccount.watchlist()).</summary>
    public async Task<HashSet<string>> GetOwnerWatchlistAsync(string token, string clientId, CancellationToken ct = default)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var start = 0;
        for (var page = 0; page < MaxPages; page++)
        {
            var root = await GetXmlAsync($"{Discover}/library/sections/watchlist/all?includeCollections=1&includeExternalMedia=1",
                token, clientId, (start, WatchlistPageSize), PlexActions.PlexTvReadOwnerWatchlist, ct);
            var items = root.Elements().Where(e => Attr(e, "guid").Length > 0).ToList();
            foreach (var item in items)
            {
                var id = PlexAgentId(Attr(item, "guid"));
                if (id is not null)
                    ids.Add(id);
            }

            start += items.Count;
            var total = ParseLong(Attr(root, "totalSize"));
            if (items.Count == 0 || (total > 0 ? start >= total : items.Count < WatchlistPageSize))
                break;
        }
        return ids;
    }

    /// <summary>
    /// Another user's watchlist through the community GraphQL API, exactly as Maintainerr does it (owner token, user
    /// uuid, cursor paging). Returns null when plex.tv refuses to share it (private profile).
    /// </summary>
    public async Task<HashSet<string>?> GetUserWatchlistAsync(string ownerToken, string clientId, string uuid, CancellationToken ct = default)
    {
        const string query = """
            query GetWatchlistHub($uuid: ID = "", $first: PaginationInt!, $after: String) {
              user(id: $uuid) {
                watchlist(first: $first, after: $after) {
                  nodes { id key title type }
                  pageInfo { hasNextPage endCursor }
                }
              }
            }
            """;

        var ids = new HashSet<string>(StringComparer.Ordinal);
        string? after = null;
        for (var page = 0; page < MaxPages; page++)
        {
            var body = JsonSerializer.Serialize(new
            {
                query,
                variables = new { uuid, first = WatchlistPageSize, skipUserState = true, after }
            });

            using var request = new HttpRequestMessage(HttpMethod.Post, Community)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            };
            AddHeaders(request, ownerToken, clientId, "application/json");

            using var resp = await SendAsync(request, PlexActions.PlexTvReadUserWatchlist, ct);
            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            var root = doc.RootElement;

            if (root.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0)
            {
                var messages = errors.EnumerateArray().Select(e => JsonRead.Str(e, "message")).ToList();
                if (messages.All(m => m.StartsWith(UnresolvedUserError, StringComparison.Ordinal)))
                    return null;
                throw new PlexTvException(Notices.PlexTvWatchlistError.Create());
            }

            if (!root.TryGetProperty("data", out var data) ||
                !data.TryGetProperty("user", out var user) || user.ValueKind != JsonValueKind.Object ||
                !user.TryGetProperty("watchlist", out var watchlist) || watchlist.ValueKind != JsonValueKind.Object)
            {
                return null;
            }

            foreach (var node in JsonRead.Array(watchlist, "nodes"))
            {
                var id = JsonRead.Str(node, "id");
                if (id.Length > 0)
                    ids.Add(id);
            }

            var pageInfo = watchlist.TryGetProperty("pageInfo", out var pi) ? pi : default;
            if (JsonRead.Bool(pageInfo, "hasNextPage") != true)
                break;
            after = JsonRead.Str(pageInfo, "endCursor");
            if (after.Length == 0)
                break;
        }
        return ids;
    }

    /// <summary>"plex://movie/5d776..." to "5d776..."; null for legacy agent GUIDs, which no watchlist uses.</summary>
    public static string? PlexAgentId(string? guid)
    {
        if (string.IsNullOrEmpty(guid) || !guid.StartsWith("plex://", StringComparison.Ordinal))
            return null;
        var slash = guid.LastIndexOf('/');
        var id = slash >= 0 ? guid[(slash + 1)..] : string.Empty;
        return id.Length > 0 ? id : null;
    }

    public static string? UuidFromThumb(string? thumb)
    {
        if (string.IsNullOrEmpty(thumb))
            return null;
        var m = AvatarUuidRegex().Match(thumb);
        return m.Success ? m.Groups[1].Value : null;
    }

    // ---------------------------------------------------------------- plumbing

    private Task<XElement> GetXmlAsync(string url, string token, string clientId, (int Start, int Size)? page, string action, CancellationToken ct) =>
        SendXmlAsync(HttpMethod.Get, url, token, clientId, action, ct, page);

    private async Task<XElement> SendXmlAsync(HttpMethod method, string url, string token, string clientId, string action, CancellationToken ct, (int Start, int Size)? page = null)
    {
        using var request = new HttpRequestMessage(method, url);
        AddHeaders(request, token, clientId, "application/xml");
        if (page is { } p)
        {
            request.Headers.TryAddWithoutValidation("X-Plex-Container-Start", p.Start.ToString(CultureInfo.InvariantCulture));
            request.Headers.TryAddWithoutValidation("X-Plex-Container-Size", p.Size.ToString(CultureInfo.InvariantCulture));
        }

        using var resp = await SendAsync(request, action, ct);
        await using var stream = await resp.Content.ReadAsStreamAsync(ct);
        try
        {
            var settings = new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null,
                MaxCharactersInDocument = 50_000_000,
                Async = true
            };
            using var reader = XmlReader.Create(stream, settings);
            var doc = await XDocument.LoadAsync(reader, LoadOptions.None, ct);
            return doc.Root ?? throw new PlexTvException(Notices.PlexTvEmptyResponse.Create(action));
        }
        catch (XmlException ex)
        {
            throw new PlexTvException(Notices.PlexTvBadResponse.Create(action), null, ex);
        }
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, string action, CancellationToken ct)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(Timeout);
        HttpResponseMessage resp;
        try
        {
            resp = await httpClientFactory.CreateClient(HttpClientName).SendAsync(request, HttpCompletionOption.ResponseContentRead, cts.Token);
        }
        catch (HttpRequestException ex)
        {
            throw new PlexTvException(Notices.PlexTvUnreachable.Create(action), null, ex);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new PlexTvException(Notices.PlexTvTimeout.Create(action), null, ex);
        }

        if (resp.IsSuccessStatusCode)
            return resp;

        var code = (int)resp.StatusCode;
        resp.Dispose();
        throw new PlexTvException(code is 401 or 403
            ? Notices.PlexTvUnauthorized.Create(code, action)
            : Notices.PlexTvHttpError.Create(code, action), code);
    }

    private void AddHeaders(HttpRequestMessage request, string token, string clientId, string accept)
    {
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue(accept));
        request.Headers.TryAddWithoutValidation("X-Plex-Token", token);
        request.Headers.TryAddWithoutValidation("X-Plex-Client-Identifier", clientId);
        request.Headers.TryAddWithoutValidation("X-Plex-Product", AppInfo.ProductName);
        request.Headers.TryAddWithoutValidation("X-Plex-Version", appInfo.Version);
    }

    private static void RequireMachineId(string machineIdentifier)
    {
        if (!MachineIdRegex().IsMatch(machineIdentifier))
            throw new PlexTvException(Notices.PlexTvInvalidMachineId.Create());
    }

    private static string Attr(XElement el, string name) => el.Attribute(name)?.Value ?? string.Empty;

    private static long ParseLong(string s) => long.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : 0;

    private static string? NullIfEmpty(string s) => s.Length == 0 ? null : s;
}
