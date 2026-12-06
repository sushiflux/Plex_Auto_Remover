using System.Globalization;
using System.Text.Json;

namespace PlexAutoRemover.Services.Plex;

/// <summary>Tolerant readers: Plex sends some ids and counters as numbers on one version and strings on another.</summary>
internal static class JsonRead
{
    public static string Str(JsonElement el, string name)
    {
        if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(name, out var v))
            return string.Empty;
        return v.ValueKind switch
        {
            JsonValueKind.String => v.GetString() ?? string.Empty,
            JsonValueKind.Number => v.GetRawText(),
            JsonValueKind.True => "1",
            JsonValueKind.False => "0",
            _ => string.Empty
        };
    }

    public static long Long(JsonElement el, string name)
    {
        if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(name, out var v))
            return 0;
        if (v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var n))
            return n;
        if (v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d))
            return (long)d;
        return v.ValueKind == JsonValueKind.String && long.TryParse(v.GetString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var p) ? p : 0;
    }

    public static int Int(JsonElement el, string name) => (int)Math.Clamp(Long(el, name), int.MinValue, int.MaxValue);

    public static int? NullableInt(JsonElement el, string name) =>
        el.ValueKind == JsonValueKind.Object && el.TryGetProperty(name, out _) ? Int(el, name) : null;

    public static bool? Bool(JsonElement el, string name)
    {
        if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(name, out var v))
            return null;
        return v.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.Number => v.TryGetInt64(out var n) && n != 0,
            JsonValueKind.String => v.GetString() is "1" or "true" or "True",
            _ => null
        };
    }

    public static DateTimeOffset? UnixTime(JsonElement el, string name)
    {
        var secs = Long(el, name);
        return secs > 0 ? DateTimeOffset.FromUnixTimeSeconds(secs) : null;
    }

    public static IEnumerable<JsonElement> Array(JsonElement el, string name)
    {
        if (el.ValueKind == JsonValueKind.Object && el.TryGetProperty(name, out var arr) && arr.ValueKind == JsonValueKind.Array)
            return arr.EnumerateArray();
        return [];
    }

    /// <summary>"/library/metadata/123" or "/library/metadata/123/children" to "123".</summary>
    public static string RatingKeyFromKey(string key)
    {
        const string prefix = "/library/metadata/";
        if (!key.StartsWith(prefix, StringComparison.Ordinal))
            return string.Empty;
        var rest = key[prefix.Length..];
        var slash = rest.IndexOf('/');
        return slash >= 0 ? rest[..slash] : rest;
    }
}
