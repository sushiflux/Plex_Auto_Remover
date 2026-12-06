using System.Text;
using System.Text.RegularExpressions;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Services.Plex;

/// <summary>
/// Builds every request URI for the Plex server. The caller only supplies a validated relative path and query
/// values; scheme, host and port always come from the configured server URL and are re-checked on the result,
/// so a value like "/https://evil/x" can never redirect the token to a foreign host.
/// </summary>
public static partial class PlexUri
{
    [GeneratedRegex(@"^/library/metadata/\d{1,12}/(thumb|art)(/\d{1,20})?\z", RegexOptions.CultureInvariant)]
    private static partial Regex ThumbPathRegex();

    // Relative API paths: segments of unreserved characters only, no "//", no "..", no scheme, no query.
    [GeneratedRegex(@"^(/[A-Za-z0-9_\-,:]+(\.[A-Za-z0-9_\-,:]+)*)+/?\z|^/\z", RegexOptions.CultureInvariant)]
    private static partial Regex RelativePathRegex();

    [GeneratedRegex(@"^\d{1,12}\z", RegexOptions.CultureInvariant)]
    private static partial Regex NumericIdRegex();

    public static bool IsValidThumbPath(string? path) => path is not null && ThumbPathRegex().IsMatch(path);

    public static bool IsValidNumericId(string? id) => id is not null && NumericIdRegex().IsMatch(id);

    /// <summary>Validates a user-entered server URL: absolute http/https, no credentials, query or fragment.</summary>
    public static bool TryParseServerUrl(string? url, out Uri baseUri, out string error)
    {
        var problem = CheckServerUrl(url, out baseUri);
        error = problem?.Message ?? string.Empty;
        return problem is null;
    }

    /// <summary>Like <see cref="TryParseServerUrl"/>, but the problem comes as the <c>invalid_plex_url</c> notice (variant in <c>problem</c>); null when the URL is fine.</summary>
    public static Notice? CheckServerUrl(string? url, out Uri baseUri)
    {
        baseUri = null!;
        if (string.IsNullOrWhiteSpace(url))
            return Notices.InvalidPlexUrlEmpty.Create();

        if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) ||
            string.IsNullOrEmpty(uri.Host))
        {
            return Notices.InvalidPlexUrlScheme.Create();
        }

        if (!string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
            return Notices.InvalidPlexUrlParts.Create();

        var path = uri.AbsolutePath.TrimEnd('/') + "/";
        baseUri = new UriBuilder(uri.Scheme, uri.Host, uri.Port, path).Uri;
        return null;
    }

    /// <summary>Builds an absolute request URI below <paramref name="baseUri"/> and asserts its origin.</summary>
    public static Uri Build(Uri baseUri, string relativePath, IEnumerable<KeyValuePair<string, string?>>? query = null)
    {
        if (string.IsNullOrEmpty(relativePath) || !RelativePathRegex().IsMatch(relativePath))
            throw new OutboundHostViolationException($"Rejected Plex request path '{relativePath}'.");

        var builder = new UriBuilder(baseUri.Scheme, baseUri.Host, baseUri.Port)
        {
            Path = baseUri.AbsolutePath.TrimEnd('/') + relativePath,
            Query = BuildQuery(query)
        };

        var result = builder.Uri;
        AssertSameOrigin(baseUri, result);
        return result;
    }

    public static void AssertSameOrigin(Uri expected, Uri actual)
    {
        if (!actual.IsAbsoluteUri ||
            !string.Equals(expected.Scheme, actual.Scheme, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(expected.IdnHost, actual.IdnHost, StringComparison.OrdinalIgnoreCase) ||
            expected.Port != actual.Port)
        {
            throw new OutboundHostViolationException(
                $"Plex request to '{actual.Scheme}://{actual.IdnHost}:{actual.Port}' does not match the configured server.");
        }
    }

    private static string BuildQuery(IEnumerable<KeyValuePair<string, string?>>? query)
    {
        if (query is null)
            return string.Empty;

        var sb = new StringBuilder();
        foreach (var (key, value) in query)
        {
            if (value is null)
                continue;
            if (sb.Length > 0)
                sb.Append('&');
            sb.Append(Uri.EscapeDataString(key)).Append('=').Append(Uri.EscapeDataString(value));
        }
        return sb.ToString();
    }
}
