using PlexAutoRemover.Services;

namespace PlexAutoRemover.Models;

/// <summary>
/// A Plex account known to the configured server. <see cref="AccountId"/> is the server-local id that also
/// appears as accountID in the playback history.
/// </summary>
public sealed class PlexAccount
{
    public int AccountId { get; set; }
    public long? PlexTvUserId { get; set; }
    public string? PlexTvUuid { get; set; }
    public string Name { get; set; } = string.Empty;

    /// <summary>"owner" | "home" | "shared" | "unknown".</summary>
    public string Kind { get; set; } = PlexAccountKinds.Unknown;

    /// <summary>Whether this account's activity protects media.</summary>
    public bool Included { get; set; } = true;

    public DateTimeOffset? LastActivityAt { get; set; }

    /// <summary>Plays counted for this account during the last refresh.</summary>
    public int ViewCount { get; set; }

    /// <summary>plex.tv reports this Home user as PIN protected.</summary>
    public bool PinProtected { get; set; }

    /// <summary>Home user PIN, encrypted with Data Protection.</summary>
    public string? HomePinEncrypted { get; set; }

    /// <summary>"ok" | "error" | "notChecked" | "pinRequired" | "disabled".</summary>
    public string StateStatus { get; set; } = PlexAccountStateStatus.NotChecked;

    /// <summary>German text of the last problem reading this user's state (kept for older clients and as fallback).</summary>
    public string? StateError { get; set; }

    /// <summary>The same problem as a <see cref="Notice"/> (code, params, cause) in JSON; null on rows from before codes existed.</summary>
    public string? StateNoticeJson { get; set; }

    /// <summary>The state problem for the UI: the stored notice, or the plain old text without a code, or null when there is none.</summary>
    public Notice? StateNotice =>
        Notice.FromJson(StateNoticeJson) ?? (string.IsNullOrWhiteSpace(StateError) ? null : Notice.Legacy(StateError));

    /// <summary>Sets status and error together so text and notice never disagree; <c>null</c> clears the error.</summary>
    public void SetState(string status, Notice? error = null)
    {
        StateStatus = status;
        StateError = error?.Message;
        StateNoticeJson = error?.ToJson();
    }

    /// <summary>How the plex.tv user was matched to this local account: "owner", "id" or "name".</summary>
    public string? PlexTvMatch { get; set; }

    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Accounts without a name and without any activity (placeholder rows seen on real servers).</summary>
    public bool IsHidden => string.IsNullOrWhiteSpace(Name) && LastActivityAt is null && ViewCount == 0;
}

public static class PlexAccountKinds
{
    public const string Owner = "owner";
    public const string Home = "home";
    public const string Shared = "shared";
    public const string Unknown = "unknown";
}

public static class PlexAccountStateStatus
{
    public const string Ok = "ok";
    public const string Error = "error";
    public const string NotChecked = "notChecked";
    public const string PinRequired = "pinRequired";
    public const string Disabled = "disabled";
}
