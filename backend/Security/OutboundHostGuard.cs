namespace PlexAutoRemover.Security;

/// <summary>Thrown when code tries to send a request to a host it is not allowed to talk to.</summary>
public sealed class OutboundHostViolationException(string message) : InvalidOperationException(message);

/// <summary>
/// Last line of defence for the fixed external services: the handler refuses any request whose host is not on
/// the client's list, whatever URL the calling code built.
/// </summary>
public sealed class OutboundHostGuard(params string[] allowedHosts) : DelegatingHandler
{
    private readonly HashSet<string> _allowed = new(allowedHosts, StringComparer.OrdinalIgnoreCase);

    public static readonly string[] PlexTvHosts = ["plex.tv", "discover.provider.plex.tv", "community.plex.tv"];
    public static readonly string[] DiscordHosts = ["discord.com", "discordapp.com"];
    public static readonly string[] GitHubHosts = ["api.github.com"];

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var uri = request.RequestUri;
        if (uri is null || !uri.IsAbsoluteUri || uri.Scheme != Uri.UriSchemeHttps || !_allowed.Contains(uri.IdnHost))
            throw new OutboundHostViolationException($"Outbound request to '{uri?.IdnHost}' is not allowed.");
        return base.SendAsync(request, cancellationToken);
    }
}
