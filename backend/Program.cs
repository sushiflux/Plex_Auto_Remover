using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Endpoints;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Deletion;
using PlexAutoRemover.Services.Plex;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    // The API only accepts small JSON bodies; nothing in this app uploads files.
    options.Limits.MaxRequestBodySize = RequestLimits.MaxJsonBodyBytes;
});

// Read through configuration (environment variables included) so the integration tests can point it elsewhere.
var configDir = builder.Configuration["CONFIG_DIR"]
    ?? (Directory.Exists("/config") ? "/config" : Path.Combine(AppContext.BaseDirectory, "data"));
Directory.CreateDirectory(configDir);
var dbPath = Path.Combine(configDir, "plex-auto-remover.db");

// Data Protection warns about unencrypted key files at every start; in the container the folder permissions
// (700/600) are the protection, so only its errors are logged.
builder.Logging.AddFilter("Microsoft.AspNetCore.DataProtection", LogLevel.Error);
// Per-request and per-SQL-command lines would flood the container log; the app logs its own operations.
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore", LogLevel.Warning);
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
var keysDir = builder.Services.AddAppDataProtection(configDir);

builder.Services.AddDbContext<AppDbContext>(opt => opt.UseSqlite($"Data Source={dbPath}"));
builder.Services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
builder.Services.Configure<JsonOptions>(o => o.SerializerOptions.MaxDepth = 32);

// Outbound HTTP: no automatic redirects anywhere (a redirect would carry the X-Plex-Token header to the new
// host), and the fixed external services may only reach their own hosts.
static SocketsHttpHandler NoRedirects() => new() { AllowAutoRedirect = false, PooledConnectionLifetime = TimeSpan.FromMinutes(5) };
builder.Services.AddHttpClient(PlexClient.HttpClientName)
    .ConfigurePrimaryHttpMessageHandler(NoRedirects)
    .ConfigureHttpClient(c => c.Timeout = Timeout.InfiniteTimeSpan);
// The factory's request logging writes the full URI at Information level. A Discord webhook URL holds its secret
// token in the path and plex.tv URIs can carry a Home user PIN in the query, so these two clients log nothing
// themselves; the services log their own lines without secrets.
builder.Services.AddHttpClient(PlexTvClient.HttpClientName)
    .RemoveAllLoggers()
    .ConfigurePrimaryHttpMessageHandler(NoRedirects)
    .AddHttpMessageHandler(() => new OutboundHostGuard(OutboundHostGuard.PlexTvHosts))
    .ConfigureHttpClient(c => c.Timeout = Timeout.InfiniteTimeSpan);
builder.Services.AddHttpClient(DiscordWebhookService.HttpClientName)
    .RemoveAllLoggers()
    .ConfigurePrimaryHttpMessageHandler(NoRedirects)
    .AddHttpMessageHandler(() => new OutboundHostGuard(OutboundHostGuard.DiscordHosts));
builder.Services.AddHttpClient(UpdateCheckService.HttpClientName)
    .ConfigurePrimaryHttpMessageHandler(NoRedirects)
    .AddHttpMessageHandler(() => new OutboundHostGuard(OutboundHostGuard.GitHubHosts));

builder.Services.AddSingleton(AppInfo.Create(builder.Environment.IsDevelopment()));
builder.Services.AddSingleton(new HostAllowlist(Environment.GetEnvironmentVariable(HostAllowlist.EnvVar), null));
builder.Services.AddSingleton<SecretProtector>();
builder.Services.AddSingleton<SettingsReader>();
builder.Services.AddSingleton<ScanCoordinator>();
builder.Services.AddSingleton<PlexClient>();
builder.Services.AddSingleton<PlexTvClient>();
builder.Services.AddSingleton<IFileSystemOps, PhysicalFileSystemOps>();
builder.Services.AddSingleton<UpdateCheckService>();
builder.Services.AddScoped<DiscordWebhookService>();
builder.Services.AddScoped<PlexAccountService>();
builder.Services.AddScoped<WatchlistService>();
builder.Services.AddScoped<ScannerService>();
builder.Services.AddScoped<DeletionService>();
builder.Services.AddHostedService<ScanSchedulerService>();
builder.Services.AddApiRateLimiting();
builder.Services.AddAppAuthentication();
builder.Services.AddSingleton(sp => new SetupCodeService(configDir, sp.GetRequiredService<ILogger<SetupCodeService>>()));
builder.Services.AddScoped<ActivityLogger>();
var trustedProxies = builder.Services.AddTrustedProxies(builder.Configuration[ForwardedHeadersSetup.EnvVar]);

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("PlexAutoRemover.Startup");
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await DatabaseInitializer.InitializeAsync(db, logger);

    var migrated = await scope.ServiceProvider.GetRequiredService<SecretProtector>().MigratePlaintextSecretsAsync(db);
    if (migrated > 0)
        logger.LogInformation("{Count} gespeicherte Zugangsdaten wurden verschlüsselt.", migrated);
    DataProtectionSetup.HardenKeyDirectory(keysDir);

    await scope.ServiceProvider.GetRequiredService<SetupCodeService>().InitializeAsync(db);
    // Lockouts live in memory only (LoginLockout): a restart is the operator's way to lift them all.
    logger.LogInformation("Anmeldesperren: Mit diesem Start sind alle Sperren nach Fehlversuchen aufgehoben.");

    var settings = await db.Settings.AsNoTracking().OrderBy(x => x.Id).FirstAsync();
    var hosts = app.Services.GetRequiredService<HostAllowlist>();
    hosts.SetPublicUrl(settings.AppPublicUrl);
    logger.LogInformation("Konfigurationsordner: {ConfigDir}. Zusätzlich erlaubte Hostnamen ({EnvVar}): {Hosts}",
        configDir, HostAllowlist.EnvVar, hosts.ExtraHosts.Count == 0 ? "keine" : string.Join(", ", hosts.ExtraHosts));
}

// Pipeline order (backend-regeln): forwarded headers (only from TRUSTED_PROXIES), rate limiter, authentication,
// authorization, endpoints; version and health are mapped last.
if (trustedProxies)
    app.UseForwardedHeaders();
app.UseSecurityHeaders();
app.UseExceptionHandler(new ExceptionHandlerOptions
{
    ExceptionHandler = ApiExceptionHandler.HandleAsync,
    // Expected failures are logged by the handler in one line; only real crashes get the framework's stack trace.
    SuppressDiagnosticsCallback = ctx => ApiExceptionHandler.IsExpected(ctx.Exception)
});
app.UseRequestSizeLimit();
app.UseHostAllowlist();
app.UseRateLimiter();
app.UseCsrfHeaderCheck();
app.UseAuthentication();
app.UseAuthorization();

var wwwroot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
var serveUi = Directory.Exists(wwwroot);
if (serveUi)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}

app.MapApi();

if (serveUi)
    app.MapFallbackToFile("index.html");

app.Run();

/// <summary>Entry point; public so the integration tests can host the app with WebApplicationFactory.</summary>
public partial class Program;
