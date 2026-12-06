namespace PlexAutoRemover.Models;

public sealed class WhitelistEntry
{
    public int Id { get; set; }
    public string PlexRatingKey { get; set; } = string.Empty;

    /// <summary>Plex GUID; keeps the protection alive across a ratingKey change (re-import, agent change).</summary>
    public string? PlexGuid { get; set; }

    public string Title { get; set; } = string.Empty;
    public string MediaType { get; set; } = "movie";
    /// <summary>Free text of the user, or <see cref="ManualReason"/> when "Behalten" was used without one.</summary>
    public string Reason { get; set; } = string.Empty;

    /// <summary>Default reason of an entry created by "Behalten" without a text (also in rows written by older versions).</summary>
    public const string ManualReason = "Manuell geschützt";
    public DateTimeOffset CreatedAt { get; set; }
}
