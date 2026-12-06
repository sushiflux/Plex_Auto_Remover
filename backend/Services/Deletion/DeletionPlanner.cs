using PlexAutoRemover.Models;

namespace PlexAutoRemover.Services.Deletion;

public sealed record DeletionPlan(
    IReadOnlyList<string> VideoFiles,
    IReadOnlyList<string> SidecarFiles,
    IReadOnlyList<string> MissingFiles,
    IReadOnlyList<string> FoldersToPrune)
{
    public IEnumerable<string> AllFiles => VideoFiles.Concat(SidecarFiles);
}

public sealed record PlanResult(DeletionPlan? Plan, Notice? Error)
{
    public bool Ok => Plan is not null;
    public string? ErrorCode => Error?.Code;
    public string? ErrorMessage => Error?.Message;
    public static PlanResult Fail(Notice error) => new(null, error);
}

/// <summary>One file that could not be deleted; <see cref="Permission"/> tells "no permission" from "in use or I/O error".</summary>
public sealed record FileDeleteFailure(string File, bool Permission, string Message);

/// <param name="Errors">German text of every failed file.</param>
/// <param name="Failures">The same failures with file and kind, for the structured notice.</param>
public sealed record ExecutionResult(int DeletedFiles, int PrunedFolders, IReadOnlyList<string> Errors, IReadOnlyList<FileDeleteFailure> Failures)
{
    /// <summary>The notice for a failed deletion (null when nothing failed): first file and kind in the params, every file in the message.</summary>
    public Notice? ToNotice()
    {
        if (Failures.Count == 0)
            return null;
        var first = Failures[0];
        return (first.Permission ? Notices.FileDeleteFailedPermission : Notices.FileDeleteFailedIo)
            .Build(null, string.Join(" ", Errors), null, first.File, Failures.Count);
    }
}

/// <summary>
/// Works out exactly which files and folders a filesystem deletion touches. Only the part files Plex reports
/// (every media version and part, every episode) plus their same-named sidecars are deleted; folders are only
/// removed when empty, bottom-up, and never at or above a mapping root or a Plex library location.
/// </summary>
public static class DeletionPlanner
{
    /// <summary>Extensions treated as sidecars of a video when they share its base name.</summary>
    public static readonly IReadOnlySet<string> SidecarExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        ".srt", ".ass", ".ssa", ".sub", ".idx", ".sup", ".vtt", ".smi", ".nfo", ".jpg", ".jpeg", ".png", ".tbn"
    };

    public static PlanResult Plan(
        IReadOnlyList<string> plexPartPaths,
        IReadOnlyList<PathMappingRule> rules,
        IReadOnlyList<string> plexLibraryLocations,
        bool pruneEmptyFolders,
        IFileSystemOps fs,
        StringComparison comparison)
    {
        var roots = PathMappingService.LocalRoots(rules);
        if (roots.Count == 0)
            return PlanResult.Fail(Notices.PathMappingMissing.Create());

        if (plexPartPaths.Count == 0)
            return PlanResult.Fail(Notices.NoMediaFiles.Create());

        var comparer = comparison == StringComparison.Ordinal ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;
        var videos = new List<string>();
        var seen = new HashSet<string>(comparer);
        foreach (var plexPath in plexPartPaths)
        {
            var local = PathMappingService.MapToLocalPath(plexPath, rules);
            if (local is null)
                return PlanResult.Fail(Notices.PathNotMapped.Create(plexPath));

            if (!roots.Any(r => PathMappingService.IsStrictlyInside(local, r, comparison)))
                return PlanResult.Fail(Notices.PathOutsideMapping.Create(local));

            if (seen.Add(local))
                videos.Add(local);
        }

        var existing = videos.Where(fs.FileExists).ToList();
        var missing = videos.Where(v => !existing.Contains(v, comparer)).ToList();
        if (existing.Count == 0)
            return PlanResult.Fail(Notices.FileNotFound.Create(videos.Count, videos[0]));

        var sidecars = FindSidecars(existing, fs, comparison, comparer);

        var folders = new List<string>();
        if (pruneEmptyFolders)
        {
            var protectedDirs = new HashSet<string>(roots, comparer);
            foreach (var location in plexLibraryLocations)
            {
                var mapped = PathMappingService.MapToLocalPath(location, rules);
                if (mapped is not null)
                    protectedDirs.Add(mapped);
            }

            var candidates = new HashSet<string>(comparer);
            foreach (var file in existing)
            {
                var dir = PathMappingService.Parent(file);
                while (dir is not null &&
                       !protectedDirs.Contains(dir) &&
                       roots.Any(r => PathMappingService.IsStrictlyInside(dir, r, comparison)) &&
                       !protectedDirs.Any(p => PathMappingService.IsStrictlyInside(p, dir, comparison)))
                {
                    candidates.Add(dir);
                    dir = PathMappingService.Parent(dir);
                }
            }

            // Deepest first so a parent is only checked after its children were removed.
            folders = candidates.OrderByDescending(d => d.Count(c => c == '/')).ThenBy(d => d, comparer).ToList();
        }

        return new PlanResult(new DeletionPlan(existing, sidecars, missing, folders), null);
    }

    public static ExecutionResult Execute(DeletionPlan plan, IFileSystemOps fs)
    {
        var errors = new List<string>();
        var failures = new List<FileDeleteFailure>();
        var deleted = 0;
        foreach (var file in plan.AllFiles)
        {
            try
            {
                if (fs.FileExists(file))
                {
                    fs.DeleteFile(file);
                    deleted++;
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                var permission = ex is UnauthorizedAccessException;
                var message = (permission ? Notices.FileDeleteFailedPermission : Notices.FileDeleteFailedIo).Create(file, 1).Message;
                errors.Add(message);
                failures.Add(new FileDeleteFailure(file, permission, message));
            }
        }

        var pruned = 0;
        if (errors.Count == 0)
        {
            foreach (var dir in plan.FoldersToPrune)
            {
                try
                {
                    if (fs.DirectoryExists(dir) && fs.IsDirectoryEmpty(dir))
                    {
                        fs.DeleteEmptyDirectory(dir);
                        pruned++;
                    }
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // A folder that cannot be removed is left in place; the media itself is gone.
                }
            }
        }

        return new ExecutionResult(deleted, pruned, errors, failures);
    }

    private static List<string> FindSidecars(IReadOnlyList<string> videos, IFileSystemOps fs, StringComparison comparison, StringComparer comparer)
    {
        var videoSet = new HashSet<string>(videos, comparer);
        var result = new List<string>();
        var seen = new HashSet<string>(comparer);

        foreach (var group in videos.GroupBy(v => PathMappingService.Parent(v) ?? "/", comparer))
        {
            var baseNames = group.Select(v => Path.GetFileNameWithoutExtension(PathMappingService.FileName(v))).ToList();
            var files = fs.EnumerateFiles(group.Key)
                .Select(PathMappingService.Normalize)
                .Where(f => f is not null && string.Equals(PathMappingService.Parent(f), group.Key, comparison))
                .Select(f => f!)
                .ToList();

            // Base names of the other main files in this folder (anything that is neither in the plan nor a sidecar,
            // e.g. "Film.Teil2.mkv" next to the candidate "Film.mkv"). A sidecar that matches one of them at least as
            // well as the candidate ("Film.Teil2.de.srt") belongs to that file and stays.
            var otherBaseNames = files
                .Where(f => !videoSet.Contains(f) && !SidecarExtensions.Contains(Path.GetExtension(f)))
                .Select(f => Path.GetFileNameWithoutExtension(PathMappingService.FileName(f)))
                .Where(b => b.Length > 0)
                .ToList();

            foreach (var normalized in files)
            {
                if (videoSet.Contains(normalized) || !seen.Add(normalized))
                    continue;

                var name = PathMappingService.FileName(normalized);
                if (!SidecarExtensions.Contains(Path.GetExtension(name)))
                    continue;
                var match = baseNames.Where(b => name.StartsWith(b + ".", comparison)).Select(b => b.Length).DefaultIfEmpty(-1).Max();
                if (match < 0)
                    continue;
                if (otherBaseNames.Any(o => o.Length >= match && name.StartsWith(o + ".", comparison)))
                    continue;
                result.Add(normalized);
            }
        }

        return result;
    }
}
