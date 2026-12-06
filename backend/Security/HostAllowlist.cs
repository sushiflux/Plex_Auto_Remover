using System.Net;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Security;

/// <summary>
/// Host header allowlist against DNS rebinding. A rebinding attack needs a public DNS name controlled by the
/// attacker in the Host header, so IP literals, single-label names and local-only suffixes are accepted, plus the
/// host of the configured public URL and whatever the operator lists in ALLOWED_HOSTS.
/// </summary>
public sealed class HostAllowlist
{
    public const string EnvVar = "ALLOWED_HOSTS";

    private static readonly string[] LocalSuffixes = [".local", ".lan", ".home.arpa", ".internal", ".localhost"];

    private readonly IReadOnlyList<string> _extraHosts;
    private volatile string? _publicHost;

    public HostAllowlist(string? allowedHostsEnv, string? appPublicUrl)
    {
        _extraHosts = ParseList(allowedHostsEnv);
        SetPublicUrl(appPublicUrl);
    }

    public IReadOnlyList<string> ExtraHosts => _extraHosts;

    /// <summary>Called on startup and whenever the settings are saved.</summary>
    public void SetPublicUrl(string? appPublicUrl)
    {
        _publicHost = Uri.TryCreate(appPublicUrl?.Trim(), UriKind.Absolute, out var uri) && !string.IsNullOrEmpty(uri.Host)
            ? Normalize(uri.Host)
            : null;
    }

    public bool IsAllowed(string? host) => IsAllowedHost(host, _extraHosts, _publicHost);

    public static bool IsAllowedHost(string? rawHost, IReadOnlyCollection<string> extraHosts, string? publicHost)
    {
        var host = Normalize(rawHost);
        if (host.Length == 0 || host.Length > 253)
            return false;

        if (IPAddress.TryParse(host, out _))
            return true;

        if (!IsValidDnsName(host))
            return false;

        if (host == "localhost" || !host.Contains('.'))
            return true;

        foreach (var suffix in LocalSuffixes)
        {
            if (host.EndsWith(suffix, StringComparison.Ordinal))
                return true;
        }

        if (publicHost is not null && host == publicHost)
            return true;

        foreach (var entry in extraHosts)
        {
            if (entry.StartsWith("*.", StringComparison.Ordinal))
            {
                if (host.EndsWith(entry[1..], StringComparison.Ordinal))
                    return true;
            }
            else if (host == entry)
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>Lower-cases and strips IPv6 brackets and a trailing dot. Ports are not part of the input.</summary>
    public static string Normalize(string? host)
    {
        if (string.IsNullOrWhiteSpace(host))
            return string.Empty;

        var h = host.Trim().ToLowerInvariant();
        if (h.StartsWith('[') && h.EndsWith(']'))
            h = h[1..^1];
        return h.TrimEnd('.');
    }

    public static IReadOnlyList<string> ParseList(string? value) =>
        string.IsNullOrWhiteSpace(value)
            ? []
            : value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(Normalize)
                .Where(h => h.Length > 0)
                .Distinct(StringComparer.Ordinal)
                .ToArray();

    private static bool IsValidDnsName(string host)
    {
        foreach (var c in host)
        {
            if (!(char.IsAsciiLetterOrDigit(c) || c is '-' or '.' or '_'))
                return false;
        }
        return !host.Contains("..", StringComparison.Ordinal);
    }

    public static Notice Rejection(string? host)
    {
        var shown = Normalize(host);
        if (shown.Length > 100)
            shown = shown[..100];
        return Notices.HostNotAllowed.Create(shown, EnvVar);
    }

    public static string RejectionMessage(string? host) => Rejection(host).Message;
}

public static class HostAllowlistMiddleware
{
    public static IApplicationBuilder UseHostAllowlist(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            var allowlist = ctx.RequestServices.GetRequiredService<HostAllowlist>();
            var host = ctx.Request.Host.HasValue ? ctx.Request.Host.Host : null;
            if (!allowlist.IsAllowed(host))
            {
                await ApiErrors.WriteAsync(ctx, StatusCodes.Status400BadRequest, HostAllowlist.Rejection(host));
                return;
            }
            await next();
        });
}
