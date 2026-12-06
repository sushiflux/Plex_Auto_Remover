using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using PlexAutoRemover.Security;

namespace PlexAutoRemover.Tests;

public class HostAllowlistTests
{
    [Theory]
    [InlineData("192.168.1.10", true)]
    [InlineData("[::1]", true)]
    [InlineData("fd00::10", true)]
    [InlineData("localhost", true)]
    [InlineData("LOCALHOST.", true)]
    [InlineData("tower", true)]
    [InlineData("tower.local", true)]
    [InlineData("nas.lan", true)]
    [InlineData("box.home.arpa", true)]
    [InlineData("svc.internal", true)]
    [InlineData("app.localhost", true)]
    [InlineData("evil.example.com", false)]
    [InlineData("tower.local.evil.com", false)]
    [InlineData("evillocal", true)] // single label: cannot be a public DNS name
    [InlineData("xn--evil.com", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("bad host", false)]
    public void BuiltInRules(string? host, bool expected) =>
        Assert.Equal(expected, HostAllowlist.IsAllowedHost(host, [], null));

    [Fact]
    public void PublicUrlHost_AndEnvHosts_AreAllowed()
    {
        var list = new HostAllowlist(" plex.example.org , *.mydomain.de ", "https://remover.example.net:8443/");
        Assert.True(list.IsAllowed("remover.example.net"));
        Assert.True(list.IsAllowed("plex.example.org"));
        Assert.True(list.IsAllowed("a.mydomain.de"));
        Assert.False(list.IsAllowed("mydomain.de.evil.com"));
        Assert.False(list.IsAllowed("other.example.net"));

        list.SetPublicUrl("");
        Assert.False(list.IsAllowed("remover.example.net"));
    }

    [Fact]
    public void RejectionMessage_NamesTheEnvVar() =>
        Assert.Contains(HostAllowlist.EnvVar, HostAllowlist.RejectionMessage("evil.example.com"));
}

public class CsrfGuardTests
{
    private static HttpRequest Request(string method, string path, string? header = null)
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Method = method;
        ctx.Request.Path = path;
        if (header is not null)
            ctx.Request.Headers[CsrfGuard.HeaderName] = header;
        return ctx.Request;
    }

    [Theory]
    [InlineData("POST", "/api/scan", true)]
    [InlineData("PUT", "/api/settings", true)]
    [InlineData("DELETE", "/api/whitelist/1", true)]
    [InlineData("PATCH", "/API/x", true)]
    [InlineData("GET", "/api/settings", false)]
    [InlineData("HEAD", "/api/health", false)]
    [InlineData("POST", "/apiary", false)]
    [InlineData("POST", "/index.html", false)]
    public void RequiresHeader(string method, string path, bool expected) =>
        Assert.Equal(expected, CsrfGuard.RequiresHeader(Request(method, path)));

    [Theory]
    [InlineData("PlexAutoRemover", true)]
    [InlineData("plexautoremover", false)]
    [InlineData("XMLHttpRequest", false)]
    [InlineData("", false)]
    public void HeaderValue(string value, bool expected) =>
        Assert.Equal(expected, CsrfGuard.HasValidHeader(Request("POST", "/api/scan", value)));

    [Fact]
    public void MissingHeader_IsInvalid() =>
        Assert.False(CsrfGuard.HasValidHeader(Request("POST", "/api/scan")));
}

public class RateLimitingTests
{
    [Fact]
    public void Ipv6_IsGroupedBy64()
    {
        var a = RateLimiting.ClientPartitionKey(IPAddress.Parse("2001:db8:1:2:aaaa::1"));
        var b = RateLimiting.ClientPartitionKey(IPAddress.Parse("2001:db8:1:2:bbbb::2"));
        var c = RateLimiting.ClientPartitionKey(IPAddress.Parse("2001:db8:1:3::1"));
        Assert.Equal(a, b);
        Assert.NotEqual(a, c);
    }

    [Fact]
    public void Ipv4_AndMappedIpv4_ShareAKey()
    {
        Assert.Equal("192.168.1.5", RateLimiting.ClientPartitionKey(IPAddress.Parse("192.168.1.5")));
        Assert.Equal("192.168.1.5", RateLimiting.ClientPartitionKey(IPAddress.Parse("::ffff:192.168.1.5")));
        Assert.Equal("unknown", RateLimiting.ClientPartitionKey(null));
    }
}

public class SecurityHeaderTests
{
    [Fact]
    public void Csp_AllowsOwnFramesOnly()
    {
        var headers = new HeaderDictionary();
        SecurityHeaders.Apply(headers);
        var csp = headers["Content-Security-Policy"].ToString();
        Assert.Contains("frame-ancestors 'self'", csp);
        Assert.Contains("object-src 'none'", csp);
        Assert.Contains("script-src 'self'", csp);
        Assert.Equal("nosniff", headers["X-Content-Type-Options"]);
    }
}

public class SecretProtectorTests
{
    [Fact]
    public void RoundTrip_AndPrefix()
    {
        var protector = new SecretProtector(new EphemeralDataProtectionProvider());
        var stored = protector.Protect("my-token");
        Assert.StartsWith(SecretProtector.Prefix, stored);
        Assert.DoesNotContain("my-token", stored);
        Assert.Equal("my-token", protector.Reveal(stored, "Token"));
        Assert.Equal("legacy-plain", protector.Reveal("legacy-plain", "Token"));
        Assert.Equal(string.Empty, protector.Reveal("", "Token"));
    }

    [Fact]
    public void ForeignKeyRing_GivesSecretUnreadable()
    {
        var stored = new SecretProtector(new EphemeralDataProtectionProvider()).Protect("x");
        var other = new SecretProtector(new EphemeralDataProtectionProvider());
        var ex = Assert.Throws<ApiException>(() => other.Reveal(stored, "Das Plex-Token"));
        Assert.Equal("secret_unreadable", ex.Code);
    }
}

public class RequestSizeLimitTests
{
    private static async Task<(int Status, string Body, bool NextCalled)> Run(long? contentLength)
    {
        var services = new ServiceCollection().BuildServiceProvider();
        var app = new ApplicationBuilder(services);
        var nextCalled = false;
        app.UseRequestSizeLimit();
        app.Run(_ => { nextCalled = true; return Task.CompletedTask; });

        var ctx = new DefaultHttpContext { RequestServices = services };
        ctx.Request.Method = "PUT";
        ctx.Request.Path = "/api/settings";
        ctx.Request.ContentLength = contentLength;
        ctx.Response.Body = new MemoryStream();
        await app.Build()(ctx);

        ctx.Response.Body.Position = 0;
        return (ctx.Response.StatusCode, await new StreamReader(ctx.Response.Body).ReadToEndAsync(TestContext.Current.CancellationToken), nextCalled);
    }

    [Fact]
    public async Task OversizedBody_GetsJson413_WithoutReachingTheHandler()
    {
        var (status, body, nextCalled) = await Run(RequestLimits.MaxJsonBodyBytes + 1);
        Assert.Equal(413, status);
        Assert.False(nextCalled);
        Assert.Contains("\"code\":\"request_too_large\"", body);
        Assert.Contains("maximal 64 KB", body);
    }

    [Fact]
    public async Task BodyAtTheLimit_PassesThrough()
    {
        var (status, _, nextCalled) = await Run(RequestLimits.MaxJsonBodyBytes);
        Assert.Equal(200, status);
        Assert.True(nextCalled);
    }
}
