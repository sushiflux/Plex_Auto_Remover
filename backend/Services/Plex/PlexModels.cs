namespace PlexAutoRemover.Services.Plex;

/// <summary>Validated base URL plus the token used for one server conversation (owner or one user's token).</summary>
public sealed record PlexServerConnection(Uri BaseUri, string Token, string ClientIdentifier)
{
    public PlexServerConnection WithToken(string token) => this with { Token = token };

    /// <summary>scheme://host:port for messages; never contains the token.</summary>
    public string DisplayOrigin => $"{BaseUri.Scheme}://{BaseUri.Authority}";
}

public sealed class PlexServerInfo
{
    public string? FriendlyName { get; init; }
    public string? Version { get; init; }
    public string? Platform { get; init; }
    public string? MachineIdentifier { get; init; }

    /// <summary>The server setting "Allow media deletion"; null when the server did not report it.</summary>
    public bool? AllowMediaDeletion { get; init; }
}

public sealed class PlexLibrarySection
{
    public string Key { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string Type { get; init; } = string.Empty; // "movie" | "show"

    /// <summary>Folder paths of the library as Plex sees them.</summary>
    public IReadOnlyList<string> Locations { get; init; } = [];
}

public sealed record PlexMediaPart(string File, long Size);

public sealed class PlexMetadata
{
    public static readonly string[] KeepLabels = ["keep", "no-delete"];

    public string RatingKey { get; init; } = string.Empty;
    public string Guid { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public int? Year { get; init; }
    public string Type { get; init; } = string.Empty;
    public string ThumbPath { get; init; } = string.Empty;
    public DateTimeOffset AddedAt { get; init; }
    public DateTimeOffset? LastViewedAt { get; init; }
    public int ViewCount { get; init; }
    public long ViewOffset { get; init; }
    public string GrandparentRatingKey { get; init; } = string.Empty;
    public string LibrarySectionId { get; init; } = string.Empty;
    public IReadOnlyList<string> Labels { get; init; } = [];
    public IReadOnlyList<PlexMediaPart> Parts { get; init; } = [];

    public long FileSizeBytes => Parts.Sum(p => p.Size);

    /// <summary>Started but not finished by the account whose token read this item.</summary>
    public bool InProgress => ViewOffset > 0;

    public bool HasKeepLabel => Labels.Any(l => KeepLabels.Contains(l, StringComparer.OrdinalIgnoreCase));
}

public sealed record PlexHistoryEntry(string RatingKey, int AccountId, DateTimeOffset ViewedAt, string GrandparentRatingKey);

public sealed record PlexLocalAccount(int Id, string Name);
