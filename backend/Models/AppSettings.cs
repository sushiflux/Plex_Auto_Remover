namespace PlexAutoRemover.Models;

/// <summary>
/// Single-row settings table (Id = 1). Secrets are stored encrypted with ASP.NET Core Data Protection
/// (see Security/SecretProtector.cs); their column names stay the legacy ones.
/// </summary>
public sealed class AppSettings
{
    public int Id { get; set; } = 1;
    public string PlexUrl { get; set; } = string.Empty;

    /// <summary>Encrypted Plex token (column "PlexToken").</summary>
    public string PlexTokenProtected { get; set; } = string.Empty;

    public int InactivityDays { get; set; } = 90;
    public int ScanIntervalDays { get; set; } = 90;
    public bool DryRun { get; set; } = false;
    public bool AutoDeleteOnScan { get; set; } = false;
    public bool DeleteEmptyFolders { get; set; } = true;

    /// <summary>Encrypted Discord webhook URL (column "DiscordWebhookUrl").</summary>
    public string DiscordWebhookUrlProtected { get; set; } = string.Empty;

    public string AppPublicUrl { get; set; } = string.Empty;
    public string PathMappingsJson { get; set; } = "[]";
    public string ExcludedLibrariesJson { get; set; } = "[]";
    public string UpdateChannel { get; set; } = "release"; // "release" | "beta" | "nightly"
    public DateTimeOffset? LastScanAt { get; set; }
    public DateTimeOffset? NextScanAt { get; set; }

    /// <summary>"plex" (delete through the Plex API) or "filesystem" (delete the reported files directly).</summary>
    public string DeletionMethod { get; set; } = DeletionMethods.Plex;

    /// <summary>"any" or "allSeen", see <see cref="ProtectionRules"/>.</summary>
    public string ProtectionRule { get; set; } = ProtectionRules.Any;

    public bool ProtectInProgress { get; set; } = true;
    public bool PerUserStateEnabled { get; set; } = false;
    public bool WatchlistProtection { get; set; } = false;
    public string NotificationLanguage { get; set; } = "de"; // "de" | "en"

    /// <summary>Stable X-Plex-Client-Identifier of this installation, generated once on first start.</summary>
    public string PlexClientIdentifier { get; set; } = string.Empty;

    /// <summary>Instance-wide "two-factor for everyone": users without 2FA must set it up after signing in.</summary>
    public bool Enforce2Fa { get; set; } = false;
}

public static class DeletionMethods
{
    public const string Plex = "plex";
    public const string FileSystem = "filesystem";

    public static bool IsValid(string? value) => value is Plex or FileSystem;
}

public static class ProtectionRules
{
    /// <summary>Protected as soon as any included user touched the item within the inactivity window.</summary>
    public const string Any = "any";

    /// <summary>Candidate only when every included, visible user has seen it and nobody touched it recently.</summary>
    public const string AllSeen = "allSeen";

    public static bool IsValid(string? value) => value is Any or AllSeen;
}
