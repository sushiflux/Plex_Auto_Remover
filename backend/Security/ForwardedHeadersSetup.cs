using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace PlexAutoRemover.Security;

/// <summary>
/// X-Forwarded-For/-Proto are honoured only from the proxies listed in TRUSTED_PROXIES (comma-separated IPs or CIDR
/// ranges, e.g. "172.17.0.1" or "10.0.0.0/8"). With it, a TLS-terminating reverse proxy makes the session cookies
/// Secure and the rate limits see the real client address. Without it, the headers are ignored entirely.
/// </summary>
public static class ForwardedHeadersSetup
{
    public const string EnvVar = "TRUSTED_PROXIES";

    /// <summary>Returns true when at least one valid proxy entry was configured.</summary>
    public static bool AddTrustedProxies(this IServiceCollection services, string? value)
    {
        var proxies = new List<IPAddress>();
        var networks = new List<System.Net.IPNetwork>();
        foreach (var entry in HostAllowlist.ParseList(value))
        {
            if (entry.Contains('/') && System.Net.IPNetwork.TryParse(entry, out var network))
                networks.Add(network);
            else if (IPAddress.TryParse(entry, out var address))
                proxies.Add(address);
            else
                throw new InvalidOperationException(
                    $"{EnvVar}: „{entry}“ ist weder eine IP-Adresse noch ein CIDR-Bereich (Beispiel: 172.17.0.1 oder 10.0.0.0/8).");
        }

        if (proxies.Count == 0 && networks.Count == 0)
            return false;

        services.Configure<ForwardedHeadersOptions>(o =>
        {
            o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            o.ForwardLimit = 1;
            o.KnownProxies.Clear();
            o.KnownIPNetworks.Clear();
            foreach (var p in proxies)
                o.KnownProxies.Add(p);
            foreach (var n in networks)
                o.KnownIPNetworks.Add(n);
        });
        return true;
    }
}
