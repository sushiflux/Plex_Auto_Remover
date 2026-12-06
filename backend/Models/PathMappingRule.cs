namespace PlexAutoRemover.Models;

/// <summary>Maps a path prefix as Plex reports it to the same folder as this container sees it.</summary>
public sealed class PathMappingRule
{
    public string PlexPrefix { get; set; } = string.Empty;
    public string LocalPrefix { get; set; } = string.Empty;
}
