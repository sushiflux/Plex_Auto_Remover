using System.Text.Json;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Services;

/// <summary>Turns the stored settings row into ready-to-use values (decrypted secrets, parsed JSON lists).</summary>
public sealed class SettingsReader(SecretProtector secrets)
{
    public bool IsPlexConfigured(AppSettings s) =>
        !string.IsNullOrWhiteSpace(s.PlexUrl) && !string.IsNullOrWhiteSpace(s.PlexTokenProtected);

    public PlexServerConnection OwnerConnection(AppSettings s)
    {
        if (!IsPlexConfigured(s))
            throw new ApiException(StatusCodes.Status400BadRequest, "plex_not_configured",
                "Plex-URL und Plex-Token müssen in den Einstellungen eingetragen sein.");
        var token = secrets.Reveal(s.PlexTokenProtected, "Das gespeicherte Plex-Token");
        return PlexClient.CreateConnection(s.PlexUrl, token, s.PlexClientIdentifier);
    }

    public string DiscordWebhookUrl(AppSettings s) => secrets.Reveal(s.DiscordWebhookUrlProtected, "Die gespeicherte Discord-Webhook-URL");

    public static List<PathMappingRule> Rules(AppSettings s) => ParseList<PathMappingRule>(s.PathMappingsJson);

    public static List<string> ExcludedLibraries(AppSettings s) => ParseList<string>(s.ExcludedLibrariesJson);

    private static List<T> ParseList<T>(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<List<T>>(json) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }
}
