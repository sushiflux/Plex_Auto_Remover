using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Tests;

/// <summary>
/// The real app in memory with its own config folder (database, key ring, setup code). Hash cost is lowered and the
/// sign-in limits are raised unless a test sets them, so only the tests about limits hit them.
/// </summary>
public sealed class AppFactory : WebApplicationFactory<Program>
{
    public AppFactory(string? configDir = null, Action<AuthOptions>? configureAuth = null)
    {
        ConfigDir = configDir ?? Path.Combine(Path.GetTempPath(), "par-it-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(ConfigDir);
        _configureAuth = configureAuth;
    }

    private readonly Action<AuthOptions>? _configureAuth;

    public string ConfigDir { get; }

    /// <summary>Leave the config folder on dispose, to start a second app on it (restart).</summary>
    public bool KeepFolder { get; init; }

    /// <summary>Extra test service registrations (fake handlers, log capture), applied after the app's own.</summary>
    public Action<IServiceCollection>? ExtraServices { get; init; }

    /// <summary>Header a test sets to act as a different client address (the test server has none of its own).</summary>
    public const string ClientIpHeader = "X-Test-Client-Ip";

    public string SetupCodePath => Path.Combine(ConfigDir, SetupCodeService.FileName);

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("CONFIG_DIR", ConfigDir);
        builder.ConfigureTestServices(services =>
        {
            services.PostConfigure<AuthOptions>(o =>
            {
                o.PasswordHashIterations = 1000;
                o.AuthAttemptsPerIpPerMinute = 10_000;
                o.AuthAttemptsPerAccountPerMinute = 10_000;
                o.AuthAttemptsPerAccountAllNetworksPerMinute = 10_000;
                _configureAuth?.Invoke(o);
            });
            // The scheduler is not part of these tests.
            var scheduler = services.Single(d => d.ImplementationType == typeof(ScanSchedulerService));
            services.Remove(scheduler);
            services.AddSingleton<IStartupFilter, TestClientIpFilter>();
            ExtraServices?.Invoke(services);
        });
    }

    /// <summary>Runs before the app's pipeline: sets the connection's remote address from <see cref="ClientIpHeader"/>.</summary>
    private sealed class TestClientIpFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use(async (ctx, nextMiddleware) =>
            {
                if (ctx.Request.Headers.TryGetValue(ClientIpHeader, out var ip) && System.Net.IPAddress.TryParse(ip, out var address))
                    ctx.Connection.RemoteIpAddress = address;
                await nextMiddleware(ctx);
            });
            next(app);
        };
    }

    public TestSession Session() => new(CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false, AllowAutoRedirect = false }));

    public async Task<T> WithDbAsync<T>(Func<AppDbContext, Task<T>> action)
    {
        await using var scope = Services.CreateAsyncScope();
        return await action(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    public string ReadSetupCode() => File.ReadAllText(SetupCodePath).Trim();

    /// <summary>Completes the first-admin setup and returns the signed-in admin session.</summary>
    public async Task<TestSession> SetupAdminAsync(string userName = "admin", string password = TestPasswords.Admin)
    {
        var s = Session();
        var res = await s.PostAsync("/api/auth/setup", new { setupCode = ReadSetupCode(), userName, password });
        await TestSession.EnsureAsync(res, HttpStatusCode.OK);
        return s;
    }

    /// <summary>Admin creates a user; the user signs in and replaces the initial password. Returns the user's session and id.</summary>
    public async Task<(TestSession Session, int Id)> CreateUserAsync(TestSession admin, string userName, string role = "viewer", string password = TestPasswords.User)
    {
        var created = await admin.PostAsync("/api/admin/users", new { userName, role, initialPassword = TestPasswords.Initial });
        var body = await TestSession.EnsureAsync(created, HttpStatusCode.OK);
        var id = body.GetProperty("id").GetInt32();

        var s = Session();
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/login", new { userName, password = TestPasswords.Initial }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await s.PostAsync("/api/account/password", new { currentPassword = TestPasswords.Initial, newPassword = password }), HttpStatusCode.OK);
        return (s, id);
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        SqliteConnection.ClearAllPools();
        if (KeepFolder)
            return;
        try { Directory.Delete(ConfigDir, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}

public static class TestPasswords
{
    public const string Admin = "Admin-Passwort-1";
    public const string User = "Viewer-Passwort-2";
    public const string Initial = "Start-Passwort-3";
}

/// <summary>
/// A browser stand-in with its own cookie jar (by name; paths are not needed for these tests). Every request carries
/// the CSRF header like the real frontend.
/// </summary>
public sealed class TestSession(HttpClient client)
{
    public Dictionary<string, string> Cookies { get; } = new(StringComparer.Ordinal);

    /// <summary>Client address this browser appears to come from (null = the test server's default).</summary>
    public string? ClientIp { get; set; }

    public HttpClient Client => client;

    public Task<HttpResponseMessage> GetAsync(string url) => SendAsync(HttpMethod.Get, url, null);
    public Task<HttpResponseMessage> PostAsync(string url, object? body = null) => SendAsync(HttpMethod.Post, url, body ?? new { });
    public Task<HttpResponseMessage> PutAsync(string url, object body) => SendAsync(HttpMethod.Put, url, body);
    public Task<HttpResponseMessage> DeleteAsync(string url) => SendAsync(HttpMethod.Delete, url, null);

    public async Task<HttpResponseMessage> SendAsync(HttpMethod method, string url, object? body, IDictionary<string, string>? cookieOverride = null)
    {
        using var req = new HttpRequestMessage(method, url);
        req.Headers.Add(CsrfGuard.HeaderName, CsrfGuard.HeaderValue);
        if (ClientIp is not null)
            req.Headers.Add(AppFactory.ClientIpHeader, ClientIp);
        var jar = cookieOverride ?? Cookies;
        if (jar.Count > 0)
            req.Headers.Add("Cookie", string.Join("; ", jar.Select(kv => $"{kv.Key}={kv.Value}")));
        if (body is not null)
            req.Content = JsonContent.Create(body);

        var res = await client.SendAsync(req, TestContext.Current.CancellationToken);
        if (cookieOverride is null && res.Headers.TryGetValues("Set-Cookie", out var setCookies))
        {
            foreach (var header in setCookies)
            {
                var first = header.Split(';')[0];
                var eq = first.IndexOf('=');
                var name = first[..eq];
                var value = first[(eq + 1)..];
                var expired = header.Contains("expires=Thu, 01 Jan 1970", StringComparison.OrdinalIgnoreCase);
                if (expired || value.Length == 0)
                    Cookies.Remove(name);
                else
                    Cookies[name] = value;
            }
        }
        return res;
    }

    public static async Task<JsonElement> EnsureAsync(HttpResponseMessage res, HttpStatusCode expected)
    {
        var text = await res.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.True(res.StatusCode == expected, $"Expected {(int)expected}, got {(int)res.StatusCode}: {text}");
        return text.Length == 0 ? default : JsonDocument.Parse(text).RootElement.Clone();
    }

    /// <summary>Asserts status and error code.</summary>
    public static async Task<JsonElement> ExpectErrorAsync(HttpResponseMessage res, HttpStatusCode status, string code)
    {
        var body = await EnsureAsync(res, status);
        Assert.Equal(code, body.GetProperty("code").GetString());
        return body;
    }
}

internal static class TotpTestCodes
{
    /// <summary>The code for the current step plus <paramref name="offset"/> (within the ±1 drift window).</summary>
    public static string Now(string base32Secret, int offset = 0) =>
        Totp.Code(Base32.Decode(base32Secret), Totp.StepAt(DateTimeOffset.UtcNow) + offset);
}
