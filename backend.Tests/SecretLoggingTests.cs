using System.Collections.Concurrent;
using System.Net;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Tests;

/// <summary>Collects every log line of the app (all categories, Information and up).</summary>
internal sealed class CapturingLoggerProvider : ILoggerProvider
{
    public ConcurrentQueue<string> Lines { get; } = new();

    public ILogger CreateLogger(string categoryName) => new Logger(categoryName, Lines);

    public void Dispose() { }

    private sealed class Logger(string category, ConcurrentQueue<string> lines) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Information;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (IsEnabled(logLevel))
                lines.Enqueue($"{category}: {formatter(state, exception)} {exception}");
        }
    }
}

public sealed class SecretLoggingTests
{
    private const string WebhookToken = "SECRET-WEBHOOK-TOKEN-abc123";

    [Fact]
    public async Task DiscordWebhook_UrlAndToken_NeverReachTheLog_OnlyTheStatus()
    {
        var logs = new CapturingLoggerProvider();
        var discord = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.NoContent));
        await using var app = new AppFactory
        {
            ExtraServices = services =>
            {
                services.AddSingleton<ILoggerProvider>(logs);
                services.AddHttpClient(DiscordWebhookService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => discord);
            }
        };
        var admin = await app.SetupAdminAsync();

        await TestSession.EnsureAsync(await admin.PostAsync("/api/settings/test-webhook",
            new { discordWebhookUrl = $"https://discord.com/api/webhooks/123456/{WebhookToken}" }), HttpStatusCode.OK);

        Assert.Single(discord.Requests); // the request really went out through the configured client
        Assert.DoesNotContain(logs.Lines, l => l.Contains(WebhookToken, StringComparison.Ordinal));
        Assert.DoesNotContain(logs.Lines, l => l.Contains("/api/webhooks/", StringComparison.Ordinal));
        Assert.Contains(logs.Lines, l => l.Contains("Discord-Webhook gesendet: HTTP 204", StringComparison.Ordinal));
    }
}
