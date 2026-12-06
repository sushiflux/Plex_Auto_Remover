using PlexAutoRemover.Models;

namespace PlexAutoRemover.Services;

/// <summary>
/// Pure path arithmetic on forward-slash paths ("/media/tv/Show" or "D:/Media/Show"). Nothing here touches the
/// disk, so the rules are the same on every OS and can be unit tested.
/// </summary>
public static class PathMappingService
{
    /// <summary>Comparison for local paths: case-insensitive only where the file system is.</summary>
    public static StringComparison PlatformComparison =>
        OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

    /// <summary>
    /// Normalises separators and resolves "." and ".." segments. Returns null for relative paths and for paths that
    /// climb above their root.
    /// </summary>
    public static string? Normalize(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return null;

        var p = path.Trim().Replace('\\', '/');
        string root;
        if (p.StartsWith('/'))
        {
            root = "/";
            p = p[1..];
        }
        else if (p.Length >= 2 && char.IsAsciiLetter(p[0]) && p[1] == ':' && (p.Length == 2 || p[2] == '/'))
        {
            root = char.ToUpperInvariant(p[0]) + ":/";
            p = p.Length > 2 ? p[3..] : string.Empty;
        }
        else
        {
            return null;
        }

        var segments = new List<string>();
        foreach (var seg in p.Split('/'))
        {
            if (seg.Length == 0 || seg == ".")
                continue;
            if (seg == "..")
            {
                if (segments.Count == 0)
                    return null;
                segments.RemoveAt(segments.Count - 1);
                continue;
            }
            segments.Add(seg);
        }

        return root + string.Join('/', segments);
    }

    public static bool IsRoot(string normalized) => normalized == "/" || (normalized.Length == 3 && normalized.EndsWith(":/", StringComparison.Ordinal));

    /// <summary>True when <paramref name="child"/> lies below <paramref name="root"/>; equal paths are not inside.</summary>
    public static bool IsStrictlyInside(string child, string root, StringComparison comparison)
    {
        var prefix = root.EndsWith('/') ? root : root + "/";
        return child.Length > prefix.Length && child.StartsWith(prefix, comparison);
    }

    public static bool IsSameOrInside(string child, string root, StringComparison comparison) =>
        string.Equals(child, root, comparison) || IsStrictlyInside(child, root, comparison);

    public static string? Parent(string normalized)
    {
        if (IsRoot(normalized))
            return null;
        var idx = normalized.LastIndexOf('/');
        if (idx < 0)
            return null;
        var parent = normalized[..idx];
        if (parent.Length == 0)
            return "/";
        if (parent.Length == 2 && parent[1] == ':')
            return parent + "/";
        return parent;
    }

    public static string FileName(string normalized)
    {
        var idx = normalized.LastIndexOf('/');
        return idx >= 0 ? normalized[(idx + 1)..] : normalized;
    }

    /// <summary>Normalised local roots of all complete rules.</summary>
    public static IReadOnlyList<string> LocalRoots(IReadOnlyList<PathMappingRule> rules) =>
        rules.Select(r => string.IsNullOrWhiteSpace(r.PlexPrefix) ? null : Normalize(r.LocalPrefix))
            .Where(r => r is not null)
            .Cast<string>()
            .Distinct()
            .ToList();

    /// <summary>
    /// Maps a path as Plex reports it to the local path through the first matching rule. Plex prefixes are matched
    /// case-insensitively (as before), the result must lie strictly inside the rule's local root. Returns null when no
    /// rule applies; there is no fallback to the raw Plex path.
    /// </summary>
    public static string? MapToLocalPath(string? plexPath, IReadOnlyList<PathMappingRule> rules)
    {
        var input = Normalize(plexPath);
        if (input is null)
            return null;

        foreach (var rule in rules)
        {
            var plexPrefix = Normalize(rule.PlexPrefix);
            var localPrefix = Normalize(rule.LocalPrefix);
            if (plexPrefix is null || localPrefix is null)
                continue;

            if (string.Equals(input, plexPrefix, StringComparison.OrdinalIgnoreCase))
                return localPrefix;

            if (!IsStrictlyInside(input, plexPrefix, StringComparison.OrdinalIgnoreCase))
                continue;

            var relative = input[(plexPrefix.TrimEnd('/').Length + 1)..];
            var combined = Normalize(localPrefix.TrimEnd('/') + "/" + relative);
            if (combined is not null && IsStrictlyInside(combined, localPrefix, StringComparison.Ordinal))
                return combined;
        }

        return null;
    }

    public const int MaxRules = 50;
    public const int MaxPathLength = 1000;

    /// <summary>
    /// Validates rules entered in the settings; returns the problem as an <c>invalid_path_mapping</c> notice (variant
    /// in the <c>problem</c> param, <c>index</c> = position in the request list, counted from 0) or null.
    /// </summary>
    public static Notice? Validate(IReadOnlyList<PathMappingRule> rules)
    {
        if (rules.Count > MaxRules)
            return Notices.PathMappingTooMany.Create(MaxRules);

        for (var i = 0; i < rules.Count; i++)
        {
            var rule = rules[i];
            if (string.IsNullOrWhiteSpace(rule.PlexPrefix) && string.IsNullOrWhiteSpace(rule.LocalPrefix))
                continue;
            if ((rule.PlexPrefix?.Length ?? 0) > MaxPathLength || (rule.LocalPrefix?.Length ?? 0) > MaxPathLength)
                return Notices.PathMappingTooLong.Create(i, MaxPathLength);

            var plex = Normalize(rule.PlexPrefix);
            var local = Normalize(rule.LocalPrefix);
            if (plex is null || local is null)
                return Notices.PathMappingNotAbsolute.Create(i, rule.PlexPrefix, rule.LocalPrefix);
            if (IsRoot(local))
                return Notices.PathMappingRootNotAllowed.Create(i, rule.PlexPrefix, rule.LocalPrefix);
        }

        return null;
    }
}
