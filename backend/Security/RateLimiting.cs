using System.Net;
using System.Threading.RateLimiting;
using Microsoft.Extensions.Options;
using PlexAutoRemover.Auth;

namespace PlexAutoRemover.Security;

public static class RateLimiting
{
    /// <summary>Requests per minute and client for the API.</summary>
    public const int ApiPermitsPerMinute = 300;

    /// <summary>
    /// Poster requests get their own, larger bucket: the candidate list loads one image per row at once and must
    /// not use up the budget of the regular API calls.
    /// </summary>
    public const int ThumbPermitsPerMinute = 1200;

    /// <summary>Endpoint policy for sign-in, second factor and setup: a small per-IP budget on top of the global one.</summary>
    public const string AuthPolicy = "auth";

    public static IServiceCollection AddApiRateLimiting(this IServiceCollection services) =>
        services.AddRateLimiter(options =>
        {
            options.AddPolicy(AuthPolicy, ctx =>
            {
                var permits = ctx.RequestServices.GetRequiredService<IOptions<AuthOptions>>().Value.AuthAttemptsPerIpPerMinute;
                return RateLimitPartition.GetFixedWindowLimiter("auth|" + ClientPartitionKey(ctx.Connection.RemoteIpAddress), _ =>
                    new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = Math.Max(1, permits),
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0,
                        AutoReplenishment = true
                    });
            });
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
            {
                var path = ctx.Request.Path;
                if (!CsrfGuard.IsApiPath(path) || path.StartsWithSegments("/api/health"))
                    return RateLimitPartition.GetNoLimiter("unlimited");

                var isThumb = path.Value?.EndsWith("/thumb", StringComparison.OrdinalIgnoreCase) == true;
                var key = (isThumb ? "thumb|" : "api|") + ClientPartitionKey(ctx.Connection.RemoteIpAddress);
                var permits = isThumb ? ThumbPermitsPerMinute : ApiPermitsPerMinute;
                return RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = permits,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0,
                    AutoReplenishment = true
                });
            });
            options.OnRejected = async (context, ct) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                    context.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(System.Globalization.CultureInfo.InvariantCulture);
                await ApiErrors.WriteAsync(context.HttpContext, StatusCodes.Status429TooManyRequests, "rate_limited",
                    "Zu viele Anfragen von dieser Adresse. Bitte einen Moment warten und es dann erneut versuchen.");
            };
        });

    /// <summary>IPv4 per address, IPv6 per /64 (one household or host usually owns a whole /64).</summary>
    public static string ClientPartitionKey(IPAddress? address)
    {
        if (address is null)
            return "unknown";

        if (address.IsIPv4MappedToIPv6)
            address = address.MapToIPv4();

        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6)
        {
            var bytes = address.GetAddressBytes();
            return Convert.ToHexString(bytes, 0, 8).ToLowerInvariant() + "::/64";
        }

        return address.ToString();
    }
}
