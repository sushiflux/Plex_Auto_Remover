using System.Globalization;
using System.Net.Http.Json;

namespace PlexAutoRemover.Services;

public sealed class DiscordWebhookService(IHttpClientFactory httpClientFactory, ILogger<DiscordWebhookService> logger)
{
    public const string HttpClientName = "discord";

    public static bool IsValidDiscordWebhookUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url) || url.Length > 500)
            return false;

        return Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
               uri.Scheme == Uri.UriSchemeHttps &&
               uri.IsDefaultPort &&
               string.IsNullOrEmpty(uri.UserInfo) &&
               (uri.Host.Equals("discord.com", StringComparison.OrdinalIgnoreCase) ||
                uri.Host.Equals("discordapp.com", StringComparison.OrdinalIgnoreCase)) &&
               uri.AbsolutePath.StartsWith("/api/webhooks/", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Builds the notification text in the configured language ("de" or "en").</summary>
    public static (string Title, string Description) BuildMessage(int candidateCount, long totalBytes, string? appPublicUrl, string language)
    {
        var en = string.Equals(language, "en", StringComparison.OrdinalIgnoreCase);
        var culture = CultureInfo.GetCultureInfo(en ? "en-US" : "de-DE");
        var sizeGb = (totalBytes / (1024.0 * 1024.0 * 1024.0)).ToString("F2", culture);
        var hasLink = !string.IsNullOrWhiteSpace(appPublicUrl);
        var link = hasLink ? $"{appPublicUrl!.TrimEnd('/')}/?tab=candidates" : null;

        if (en)
        {
            var linkText = hasLink
                ? $"[Review and confirm in the web UI]({link})"
                : "Open the Plex Auto Remover web UI on your server to review the list.";
            return ("Plex storage check finished",
                $"Found **{candidateCount}** untouched items (**{sizeGb} GB** could be freed).\n\n{linkText}");
        }

        var linkTextDe = hasLink
            ? $"[Jetzt in der Web-UI prüfen & bestätigen]({link})"
            : "Öffne die Plex Auto Remover Web-UI auf deinem Server, um die Liste zu prüfen.";
        return ("Plex-Speicherprüfung abgeschlossen",
            $"Es wurden **{candidateCount}** unberührte Medien gefunden (**{sizeGb} GB** potenziell frei).\n\n{linkTextDe}");
    }

    /// <summary>Sends the scan notification; on failure the notice says why (codes <c>discord_*</c>, see API.md).</summary>
    public async Task<(bool Success, Notice? Error)> SendScanNotificationAsync(
        string webhookUrl,
        int candidateCount,
        long totalBytes,
        string? appPublicUrl,
        string language,
        CancellationToken ct = default)
    {
        if (!IsValidDiscordWebhookUrl(webhookUrl))
            return (false, Notices.DiscordWebhookInvalid.Create());

        var (title, description) = BuildMessage(candidateCount, totalBytes, appPublicUrl, language);
        var payload = new
        {
            username = AppInfo.ProductName,
            embeds = new[] { new { title, description, color = 0xE5A00D } }
        };

        try
        {
            var client = httpClientFactory.CreateClient(HttpClientName);
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(10));
            using var resp = await client.PostAsJsonAsync(webhookUrl, payload, cts.Token);
            // The webhook URL carries its secret token in the path: log lines name the status only, never the URL
            // (the factory's own request logging is switched off for this client in Program.cs).
            logger.LogInformation("Discord-Webhook gesendet: HTTP {Status}", (int)resp.StatusCode);
            if (!resp.IsSuccessStatusCode)
                return (false, Notices.DiscordHttpError.Create((int)resp.StatusCode));

            return (true, null);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Discord-Webhook: keine Antwort innerhalb von 10 Sekunden.");
            return (false, Notices.DiscordTimeout.Create(10));
        }
        catch (HttpRequestException ex)
        {
            // Only the error category: the exception text could quote the request URI.
            logger.LogWarning("Discord-Webhook nicht gesendet: {Error}", ex.HttpRequestError);
            return (false, Notices.DiscordUnreachable.Create());
        }
    }
}
