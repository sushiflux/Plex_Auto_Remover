using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Services.Plex;

public enum PlexFailureKind
{
    Unreachable,
    Timeout,
    Unauthorized,
    HttpError,
    InvalidResponse
}

/// <summary>A failed call to the Plex server, carrying enough detail for a concrete German message.</summary>
public sealed class PlexRequestException(PlexFailureKind kind, string origin, int? statusCode, Exception? inner = null)
    : Exception($"Plex request to {origin} failed: {kind} {statusCode}", inner)
{
    public PlexFailureKind Kind { get; } = kind;
    public string Origin { get; } = origin;
    public int? StatusCode { get; } = statusCode;

    /// <summary>
    /// The user-facing cause with code and params; <paramref name="action"/> says what the app was doing. Codes:
    /// <c>plex_unauthorized</c> for a rejected token, otherwise <c>plex_unreachable</c> with the param <c>kind</c>.
    /// </summary>
    public Notice ToNotice(PlexAction action) => Kind switch
    {
        PlexFailureKind.Unreachable => Notices.PlexUnreachable.Build(null, null, action.Extra, Origin, action.Key),
        PlexFailureKind.Timeout => Notices.PlexTimeout.Build(null, null, action.Extra, Origin, action.Key),
        PlexFailureKind.Unauthorized => Notices.PlexUnauthorized.Build(null, null, action.Extra, Origin, StatusCode, action.Key),
        PlexFailureKind.HttpError => Notices.PlexHttpError.Build(null, null, action.Extra, Origin, StatusCode, action.Key),
        _ => Notices.PlexBadResponse.Build(null, null, action.Extra, Origin, action.Key)
    };

    /// <summary>German, user-facing cause (the message of <see cref="ToNotice"/>).</summary>
    public string Describe(PlexAction action) => ToNotice(action).Message;

    /// <summary>
    /// 502 for an API response. With <paramref name="wrapper"/> (for example plex_accounts_unavailable) the Plex failure
    /// becomes its <c>cause</c>; without it the error carries the Plex failure's own code. <paramref name="field"/> names
    /// the request property the failure points at (the Plex URL or token of the connection test).
    /// </summary>
    public ApiException ToApiException(PlexAction action, NoticeDef? wrapper = null, string? field = null)
    {
        var cause = ToNotice(action);
        return new ApiException(StatusCodes.Status502BadGateway, wrapper is null ? cause : wrapper.WithCause(cause), field, this);
    }
}

/// <summary>
/// Client for the configured Plex Media Server. All request URIs come from <see cref="PlexUri.Build"/>, so the
/// token is only ever sent to the configured scheme, host and port.
/// </summary>
public sealed class PlexClient(IHttpClientFactory httpClientFactory, AppInfo appInfo)
{
    public const string HttpClientName = "plex";
    public const int PageSize = 500;
    public const long MaxThumbBytes = 10 * 1024 * 1024;
    private const int MaxPages = 20_000;

    private static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(20);
    private static readonly TimeSpan ListTimeout = TimeSpan.FromSeconds(60);

    public static PlexServerConnection CreateConnection(string? url, string token, string clientIdentifier)
    {
        if (PlexUri.CheckServerUrl(url, out var baseUri) is { } urlProblem)
            throw new ApiException(StatusCodes.Status400BadRequest, urlProblem);
        if (string.IsNullOrWhiteSpace(token))
            throw new ApiException(StatusCodes.Status400BadRequest, "plex_not_configured", "Es ist kein Plex-Token eingetragen.");
        return new PlexServerConnection(baseUri, token.Trim(), clientIdentifier);
    }

    // ---------------------------------------------------------------- server

    public async Task<PlexServerInfo> GetServerInfoAsync(PlexServerConnection conn, CancellationToken ct = default) =>
        await GetJsonAsync(conn, HttpMethod.Get, "/", null, DefaultTimeout, null, root =>
        {
            var mc = MediaContainer(root);
            return new PlexServerInfo
            {
                FriendlyName = NullIfEmpty(JsonRead.Str(mc, "friendlyName")),
                Version = NullIfEmpty(JsonRead.Str(mc, "version")),
                Platform = NullIfEmpty(JsonRead.Str(mc, "platform")),
                MachineIdentifier = NullIfEmpty(JsonRead.Str(mc, "machineIdentifier")),
                AllowMediaDeletion = JsonRead.Bool(mc, "allowMediaDeletion")
            };
        }, ct) ?? new PlexServerInfo();

    public async Task<IReadOnlyList<PlexLocalAccount>> GetAccountsAsync(PlexServerConnection conn, CancellationToken ct = default) =>
        await GetJsonAsync<IReadOnlyList<PlexLocalAccount>>(conn, HttpMethod.Get, "/accounts", null, DefaultTimeout, null, root =>
            JsonRead.Array(MediaContainer(root), "Account")
                .Select(a => new PlexLocalAccount(JsonRead.Int(a, "id"), JsonRead.Str(a, "name")))
                .Where(a => a.Id > 0)
                .ToList(), ct) ?? [];

    // ---------------------------------------------------------------- libraries

    public async Task<IReadOnlyList<PlexLibrarySection>> GetLibrariesAsync(PlexServerConnection conn, CancellationToken ct = default)
    {
        var result = await GetJsonAsync(conn, HttpMethod.Get, "/library/sections", null, DefaultTimeout, null, root =>
            JsonRead.Array(MediaContainer(root), "Directory")
                .Select(d => new PlexLibrarySection
                {
                    Key = JsonRead.Str(d, "key"),
                    Title = JsonRead.Str(d, "title"),
                    Type = JsonRead.Str(d, "type"),
                    Locations = JsonRead.Array(d, "Location").Select(l => JsonRead.Str(l, "path")).Where(p => p.Length > 0).ToList()
                })
                .Where(s => s.Type is "movie" or "show" && PlexUri.IsValidNumericId(s.Key))
                .ToList(), ct);
        return result ?? [];
    }

    /// <summary>All items of one type in a section (1 = movie, 2 = show, 4 = episode), paged.</summary>
    public Task<List<PlexMetadata>> GetSectionItemsAsync(PlexServerConnection conn, string sectionKey, int plexType, CancellationToken ct = default)
    {
        RequireNumeric(sectionKey);
        return GetPagedAsync(conn, $"/library/sections/{sectionKey}/all",
            [new("type", plexType.ToString(CultureInfo.InvariantCulture)), new("includeGuids", "1")],
            "Metadata", ParseMetadata, ct);
    }

    /// <summary>Label names used in a section; lets the scan skip per-item label lookups when no keep label exists.</summary>
    public async Task<IReadOnlyList<string>> GetSectionLabelsAsync(PlexServerConnection conn, string sectionKey, CancellationToken ct = default)
    {
        RequireNumeric(sectionKey);
        var result = await GetJsonAsync(conn, HttpMethod.Get, $"/library/sections/{sectionKey}/label", null, DefaultTimeout, null, root =>
            JsonRead.Array(MediaContainer(root), "Directory")
                .Select(d => NullIfEmpty(JsonRead.Str(d, "title")) ?? JsonRead.Str(d, "tag"))
                .Where(t => t.Length > 0)
                .ToList(), ct);
        return result ?? [];
    }

    /// <summary>Full metadata of one item (includes labels, GUID and all media parts); null when Plex no longer knows it.</summary>
    public async Task<PlexMetadata?> GetMetadataAsync(PlexServerConnection conn, string ratingKey, CancellationToken ct = default)
    {
        RequireNumeric(ratingKey);
        return await GetJsonAsync(conn, HttpMethod.Get, $"/library/metadata/{ratingKey}", [new("includeGuids", "1")], DefaultTimeout, null,
            root => JsonRead.Array(MediaContainer(root), "Metadata").Select(ParseMetadata).FirstOrDefault(), ct, notFoundIsNull: true);
    }

    /// <summary>All episodes of a show, paged.</summary>
    public Task<List<PlexMetadata>> GetLeavesAsync(PlexServerConnection conn, string showRatingKey, CancellationToken ct = default)
    {
        RequireNumeric(showRatingKey);
        return GetPagedAsync(conn, $"/library/metadata/{showRatingKey}/allLeaves", null, "Metadata", ParseMetadata, ct);
    }

    // ---------------------------------------------------------------- history

    /// <summary>
    /// Completed plays of all accounts (owner token), newest first, paged until totalSize. Optionally limited to one
    /// item; for a show id Plex returns the history of all its episodes. Failure is fatal for the caller by design:
    /// without the history nothing is known about other users.
    /// </summary>
    public async Task<List<PlexHistoryEntry>> GetHistoryAsync(PlexServerConnection conn, string? metadataItemId = null, CancellationToken ct = default)
    {
        var query = new List<KeyValuePair<string, string?>> { new("sort", "viewedAt:desc") };
        if (metadataItemId is not null)
        {
            RequireNumeric(metadataItemId);
            query.Add(new("metadataItemID", metadataItemId));
        }

        try
        {
            return await GetPagedAsync(conn, "/status/sessions/history/all", query, "Metadata", ParseHistoryEntry, ct);
        }
        catch (PlexRequestException ex)
        {
            throw ex.ToApiException(PlexActions.ReadHistory, Notices.PlexHistoryUnavailable);
        }
    }

    // ---------------------------------------------------------------- actions

    public async Task DeleteMetadataAsync(PlexServerConnection conn, string ratingKey, CancellationToken ct = default)
    {
        RequireNumeric(ratingKey);
        await GetJsonAsync<bool>(conn, HttpMethod.Delete, $"/library/metadata/{ratingKey}", null, ListTimeout, null, _ => true, ct, allowEmptyBody: true);
    }

    public async Task RefreshSectionAsync(PlexServerConnection conn, string sectionKey, CancellationToken ct = default)
    {
        RequireNumeric(sectionKey);
        await GetJsonAsync<bool>(conn, HttpMethod.Get, $"/library/sections/{sectionKey}/refresh", null, DefaultTimeout, null, _ => true, ct, allowEmptyBody: true);
    }

    /// <summary>Poster or background image. The path must already have passed <see cref="PlexUri.IsValidThumbPath"/>.</summary>
    public async Task<(byte[] Bytes, string ContentType)?> GetThumbAsync(PlexServerConnection conn, string thumbPath, CancellationToken ct = default)
    {
        if (!PlexUri.IsValidThumbPath(thumbPath))
            return null;

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(DefaultTimeout);
        using var resp = await SendAsync(conn, HttpMethod.Get, thumbPath, null, null, accept: "image/*", cts.Token, ct);
        if (resp.StatusCode == HttpStatusCode.NotFound)
            return null;
        EnsureSuccess(conn, resp);

        var contentType = resp.Content.Headers.ContentType?.MediaType ?? "image/jpeg";
        if (!contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            return null;
        if (resp.Content.Headers.ContentLength is > MaxThumbBytes)
            return null;

        await using var stream = await resp.Content.ReadAsStreamAsync(cts.Token);
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await stream.ReadAsync(chunk, cts.Token)) > 0)
        {
            if (buffer.Length + read > MaxThumbBytes)
                return null;
            buffer.Write(chunk, 0, read);
        }
        return (buffer.ToArray(), contentType);
    }

    // ---------------------------------------------------------------- plumbing

    private async Task<List<T>> GetPagedAsync<T>(
        PlexServerConnection conn, string path, IEnumerable<KeyValuePair<string, string?>>? query, string arrayName,
        Func<JsonElement, T?> parse, CancellationToken ct) where T : class
    {
        var results = new List<T>();
        var start = 0;
        for (var page = 0; page < MaxPages; page++)
        {
            var (items, rawCount, total) = await GetJsonAsync(conn, HttpMethod.Get, path, query, ListTimeout, (start, PageSize), root =>
            {
                var mc = MediaContainer(root);
                var raw = JsonRead.Array(mc, arrayName).ToList();
                long? totalSize = mc.ValueKind == JsonValueKind.Object && mc.TryGetProperty("totalSize", out _) ? JsonRead.Long(mc, "totalSize") : null;
                return (raw.Select(parse).Where(x => x is not null).Cast<T>().ToList(), raw.Count, totalSize);
            }, ct);

            results.AddRange(items);
            start += rawCount;
            if (rawCount == 0)
                break;
            if (total is long t ? start >= t : rawCount < PageSize)
                break;
        }
        return results;
    }

    private async Task<T?> GetJsonAsync<T>(
        PlexServerConnection conn, HttpMethod method, string path, IEnumerable<KeyValuePair<string, string?>>? query,
        TimeSpan timeout, (int Start, int Size)? page, Func<JsonElement, T> parse, CancellationToken ct,
        bool notFoundIsNull = false, bool allowEmptyBody = false)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try
        {
            using var resp = await SendAsync(conn, method, path, query, page, accept: "application/json", cts.Token, ct);
            if (notFoundIsNull && resp.StatusCode == HttpStatusCode.NotFound)
                return default;
            EnsureSuccess(conn, resp);

            if (allowEmptyBody)
                return parse(default);

            await using var stream = await resp.Content.ReadAsStreamAsync(cts.Token);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cts.Token);
            return parse(doc.RootElement);
        }
        catch (JsonException ex)
        {
            throw new PlexRequestException(PlexFailureKind.InvalidResponse, conn.DisplayOrigin, null, ex);
        }
        catch (Exception ex) when (ex is IOException or HttpRequestException && !ct.IsCancellationRequested)
        {
            // The body is read after ResponseHeadersRead: a connection dropped mid-body ends up here (HttpIOException).
            throw new PlexRequestException(PlexFailureKind.Unreachable, conn.DisplayOrigin, null, ex);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new PlexRequestException(PlexFailureKind.Timeout, conn.DisplayOrigin, null, ex);
        }
    }

    private async Task<HttpResponseMessage> SendAsync(
        PlexServerConnection conn, HttpMethod method, string path, IEnumerable<KeyValuePair<string, string?>>? query,
        (int Start, int Size)? page, string accept, CancellationToken timeoutToken, CancellationToken callerToken)
    {
        var allQuery = new List<KeyValuePair<string, string?>>(query ?? []);
        if (page is { } p)
        {
            // python-plexapi pages with these headers, the API spec documents them as query parameters; send both.
            allQuery.Add(new("X-Plex-Container-Start", p.Start.ToString(CultureInfo.InvariantCulture)));
            allQuery.Add(new("X-Plex-Container-Size", p.Size.ToString(CultureInfo.InvariantCulture)));
        }

        var uri = PlexUri.Build(conn.BaseUri, path, allQuery);
        using var request = new HttpRequestMessage(method, uri);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue(accept));
        request.Headers.TryAddWithoutValidation("X-Plex-Token", conn.Token);
        request.Headers.TryAddWithoutValidation("X-Plex-Client-Identifier", conn.ClientIdentifier);
        request.Headers.TryAddWithoutValidation("X-Plex-Product", AppInfo.ProductName);
        request.Headers.TryAddWithoutValidation("X-Plex-Version", appInfo.Version);
        if (page is { } hp)
        {
            request.Headers.TryAddWithoutValidation("X-Plex-Container-Start", hp.Start.ToString(CultureInfo.InvariantCulture));
            request.Headers.TryAddWithoutValidation("X-Plex-Container-Size", hp.Size.ToString(CultureInfo.InvariantCulture));
        }

        // Re-check right before sending: the token must never leave for another origin.
        PlexUri.AssertSameOrigin(conn.BaseUri, request.RequestUri!);

        var client = httpClientFactory.CreateClient(HttpClientName);
        try
        {
            return await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeoutToken);
        }
        catch (HttpRequestException ex)
        {
            throw new PlexRequestException(PlexFailureKind.Unreachable, conn.DisplayOrigin, null, ex);
        }
        catch (OperationCanceledException ex) when (!callerToken.IsCancellationRequested)
        {
            throw new PlexRequestException(PlexFailureKind.Timeout, conn.DisplayOrigin, null, ex);
        }
    }

    private static void EnsureSuccess(PlexServerConnection conn, HttpResponseMessage resp)
    {
        if (resp.IsSuccessStatusCode)
            return;
        var code = (int)resp.StatusCode;
        throw new PlexRequestException(
            code is 401 or 403 ? PlexFailureKind.Unauthorized : PlexFailureKind.HttpError, conn.DisplayOrigin, code);
    }

    private static JsonElement MediaContainer(JsonElement root) =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty("MediaContainer", out var mc) ? mc : default;

    private static void RequireNumeric(string id)
    {
        if (!PlexUri.IsValidNumericId(id))
            throw new OutboundHostViolationException($"Rejected Plex id '{id}'.");
    }

    private static string? NullIfEmpty(string s) => s.Length == 0 ? null : s;

    internal static PlexMetadata ParseMetadata(JsonElement el)
    {
        var parts = new List<PlexMediaPart>();
        foreach (var media in JsonRead.Array(el, "Media"))
        {
            foreach (var part in JsonRead.Array(media, "Part"))
            {
                var file = JsonRead.Str(part, "file");
                if (file.Length > 0)
                    parts.Add(new PlexMediaPart(file, JsonRead.Long(part, "size")));
            }
        }

        var grandparent = JsonRead.Str(el, "grandparentRatingKey");
        if (grandparent.Length == 0)
            grandparent = JsonRead.RatingKeyFromKey(JsonRead.Str(el, "grandparentKey"));

        return new PlexMetadata
        {
            RatingKey = JsonRead.Str(el, "ratingKey"),
            Guid = JsonRead.Str(el, "guid"),
            Title = JsonRead.Str(el, "title"),
            Year = JsonRead.NullableInt(el, "year"),
            Type = JsonRead.Str(el, "type"),
            ThumbPath = JsonRead.Str(el, "thumb"),
            // A missing addedAt counts as "just added", which never makes an item a candidate.
            AddedAt = JsonRead.UnixTime(el, "addedAt") ?? DateTimeOffset.UtcNow,
            LastViewedAt = JsonRead.UnixTime(el, "lastViewedAt"),
            ViewCount = JsonRead.Int(el, "viewCount"),
            ViewOffset = JsonRead.Long(el, "viewOffset"),
            GrandparentRatingKey = grandparent,
            LibrarySectionId = JsonRead.Str(el, "librarySectionID"),
            Labels = JsonRead.Array(el, "Label").Select(l => JsonRead.Str(l, "tag")).Where(t => t.Length > 0).ToList(),
            Parts = parts
        };
    }

    internal static PlexHistoryEntry? ParseHistoryEntry(JsonElement el)
    {
        var ratingKey = JsonRead.Str(el, "ratingKey");
        if (ratingKey.Length == 0)
            ratingKey = JsonRead.RatingKeyFromKey(JsonRead.Str(el, "key"));
        var viewedAt = JsonRead.UnixTime(el, "viewedAt");
        var accountId = JsonRead.Int(el, "accountID");
        if (ratingKey.Length == 0 || viewedAt is null)
            return null;

        var grandparent = JsonRead.Str(el, "grandparentRatingKey");
        if (grandparent.Length == 0)
            grandparent = JsonRead.RatingKeyFromKey(JsonRead.Str(el, "grandparentKey"));
        return new PlexHistoryEntry(ratingKey, accountId, viewedAt.Value, grandparent);
    }
}
